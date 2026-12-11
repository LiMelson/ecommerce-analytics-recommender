"""Worker availability and short-window recommendation service metrics."""

from collections import deque
from math import ceil
from threading import Lock
from time import monotonic

import httpx
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from .models import AppSetting, Dataset, Job, now

WORKERS = {"import_worker": "heartbeat:import", "training_worker": "heartbeat:training"}
STALE_SECONDS = 60
WINDOW_SECONDS = 900


class RecommendationMonitor:
    def __init__(self):
        self.samples = deque(maxlen=4096)
        self.lock = Lock()

    def record(self, duration, status):
        with self.lock:
            self.samples.append((monotonic(), duration * 1000, status))

    def summary(self):
        threshold = monotonic() - WINDOW_SECONDS
        with self.lock:
            while self.samples and self.samples[0][0] < threshold:
                self.samples.popleft()
            samples = list(self.samples)
        latency = sorted(duration for _, duration, status in samples if status < 400)
        return {
            "requests": len(samples),
            "errors": sum(status >= 500 for _, _, status in samples),
            "p95_ms": round(latency[ceil(0.95 * len(latency)) - 1], 1) if latency else None,
            "window_seconds": WINDOW_SECONDS,
        }


def worker_key(worker_id):
    return f"job-worker:{worker_id}"


def worker_heartbeat(db_factory, training, worker_id=None, *, job_id=None):
    key = WORKERS["training_worker" if training else "import_worker"]
    value = str(now())
    entries = {key: value}
    if worker_id:
        entries[worker_key(worker_id)] = f"{value}:{job_id or ''}"
    with db_factory() as db:
        for attempt in range(2):
            try:
                for heartbeat_key, heartbeat_value in entries.items():
                    row = db.get(AppSetting, heartbeat_key)
                    if row is None:
                        db.add(AppSetting(key=heartbeat_key, value=heartbeat_value))
                    else:
                        row.value = heartbeat_value
                db.commit()
                return
            except IntegrityError:
                # Another worker can create the shared lane key at the same time.
                db.rollback()
                if attempt:
                    raise


def database_services(state):
    services = {"mysql": False, "clickhouse": False}
    try:
        with state.db.engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        services["mysql"] = True
    except Exception:
        pass
    try:
        services["clickhouse"] = state.analytics.ping()
    except Exception:
        pass
    return services


def recommendation_service(url):
    if not url:
        return "unconfigured"
    try:
        target = httpx.URL(url)
        prefix = target.path.rsplit("/", 1)[0]
        ready = target.copy_with(path=f"{prefix}/ready", query=None, fragment=None)
        response = httpx.get(ready, timeout=2, follow_redirects=False)
        return "ready" if response.is_success and response.json().get("status") == "ready" else "error"
    except (httpx.HTTPError, ValueError, AttributeError):
        return "offline"


def operations_status(state, db, owner):
    services = {name: "ready" if healthy else "error" for name, healthy in database_services(state).items()}
    services["recommendation"] = recommendation_service(state.settings.recommender_url)
    for service, key in WORKERS.items():
        entry = db.get(AppSetting, key)
        services[service] = (
            "ready" if entry and entry.value.isdecimal() and now() - int(entry.value) <= STALE_SECONDS else "offline"
        )
    rows = db.execute(
        select(Job.status, func.count(), func.min(Job.created_at))
        .join(Dataset, Job.dataset_id == Dataset.id)
        .where(Job.created_by == owner, Dataset.created_by == owner)
        .group_by(Job.status)
    ).all()
    queue = {status: 0 for status in ("queued", "running", "ready", "failed")}
    queue["oldest_seconds"] = None
    for status, count, oldest in rows:
        if status in queue:
            queue[status] = count
        if status == "queued":
            queue["oldest_seconds"] = max(0, now() - oldest)
    return {"services": services, "queue": queue, "recommendations": state.recommendation_monitor.summary()}
