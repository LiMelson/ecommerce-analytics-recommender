"""Durable SQL job queue; run separately: python -m app.worker."""

import argparse
import csv
import logging
import time
from threading import Event, Thread
from uuid import uuid4

from sqlalchemy import select

from .analytics import Analytics
from .common import workspace_setting
from .config import Settings
from .db import Database
from .importing import ImportValidationError, file_hash, import_job_source, records
from .ingestion import (
    check_import_quality,
    cleaned_records,
    import_reject_path,
    new_import_report,
    reject_writer,
    update_rejected_ratio,
)
from .job_recovery import OPERATIONAL_MESSAGE, fail_job, recover_abandoned_jobs
from .models import Dataset, Job, audit, now
from .operations import worker_heartbeat
from .training import enqueue_training, train_job

logger = logging.getLogger(__name__)


def claim(db_factory, *, training=False, worker_id=None):
    with db_factory() as db:
        job = db.scalar(
            select(Job)
            .where(Job.status == "queued", Job.kind == "train" if training else Job.kind != "train")
            .order_by(Job.created_at, Job.id)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        if not job:
            return None
        job.status = "running"
        job.updated_at = now()
        job.payload = {
            **job.payload,
            "started_at": job.updated_at,
            "stage": {"import": "validating", "export": "exporting", "train": "snapshot"}[job.kind],
        }
        if worker_id:
            job.payload = {**job.payload, "worker_id": worker_id}
        if job.kind == "import":
            db.get(Dataset, job.dataset_id).status = "importing"
        db.commit()
        return job.id


def run_job(job_id, db_factory, analytics, settings):
    with db_factory() as db:
        job = db.get(Job, job_id)
        if not job or job.status != "running":
            return
        dataset_id, payload, actor, kind = job.dataset_id, job.payload, job.created_by, job.kind

    def heartbeat(count=None, *, stage=None, total_rows=None):
        with db_factory() as db:
            job = db.get(Job, job_id, with_for_update=True)
            if job.status != "running":
                raise ImportValidationError("任务已被结束，请重新提交")
            job.updated_at = now()
            if count is not None:
                job.processed_rows = count
            if stage is not None or total_rows is not None:
                progress = dict(job.payload)
                if stage is not None:
                    progress["stage"] = stage
                if total_rows is not None:
                    progress["total_rows"] = total_rows
                job.payload = progress
            db.commit()

    report = None
    try:
        with db_factory() as db:
            if db.get(Dataset, dataset_id).created_by != actor:
                raise ImportValidationError("任务与数据集账号不一致")
        if kind == "export":
            export_file(job_id, dataset_id, payload, db_factory, analytics, settings, heartbeat)
            return
        if kind == "train":
            train_job(job_id, db_factory, analytics, settings, heartbeat)
            return
        path = import_job_source(settings, actor, payload)
        heartbeat(stage="validating")
        checksum = file_hash(path)
        batch, count = [], 0
        options = payload.get("options", {})
        if options.get("clean"):
            report = new_import_report(options)
        heartbeat(stage="loading")
        with reject_writer(import_reject_path(settings, job_id)) as log_rejection:
            parsed = (
                cleaned_records(path, settings.import_batch_size, options, report, log_rejection)
                if report is not None
                else records(path, settings.import_batch_size)
            )
            for sequence, record in parsed:
                batch.append([dataset_id, sequence, *record])
                count += 1
                if len(batch) >= settings.import_batch_size:
                    analytics.insert(batch)
                    if report is not None:
                        report["written"] = count
                    batch = []
                    heartbeat(count)
        if report is not None:
            check_import_quality(report)
        if batch:
            analytics.insert(batch)
            if report is not None:
                report["written"] = count
        if not count:
            raise ImportValidationError("文件没有行为记录")
        import_job_source(settings, actor, payload)
        heartbeat(count, stage="summarizing", total_rows=count)
        summary = analytics.summarize(dataset_id, heartbeat)
        if report is not None:
            summary["import_report"] = report
        with db_factory() as db:
            job = db.get(Job, job_id, with_for_update=True)
            dataset = db.get(Dataset, dataset_id)
            if job.status != "running":
                raise ImportValidationError("任务已被结束，不发布此版本")
            dataset.status, dataset.row_count, dataset.sha256 = "ready", count, checksum
            dataset.start_ms, dataset.end_ms, dataset.summary = summary["start_ms"], summary["end_ms"], summary
            if payload["activate"]:
                setting = workspace_setting(db, actor, "active_dataset", write=True)
                if setting.value == payload["previous_active"]:
                    setting.value = dataset_id
            job.status, job.processed_rows, job.updated_at = "ready", count, now()
            if report is not None:
                job.payload = {**job.payload, "import_report": report}
            train = enqueue_training(db, dataset, related_job_id=job.id)
            job.payload = {**job.payload, "related_job_id": train.id}
            audit(
                db,
                actor,
                "数据管理",
                "导入完成",
                f"数据集 {dataset_id}；{count} 条；跳过 {report['rejected'] if report else 0} 条",
            )
            db.commit()
    except Exception as exc:
        if isinstance(exc, ImportValidationError):
            code = "source_invalid" if exc.reason == "source_invalid" else "validation"
            error = str(exc)
            logger.warning("Job rejected: %s (%s)", job_id, exc.reason)
        else:
            code, error = "operational", OPERATIONAL_MESSAGE
            logger.exception("Job failed: %s", job_id)
        with db_factory() as db:
            job = db.get(Job, job_id, with_for_update=True)
            if job.status != "running":
                return
            if report is not None:
                update_rejected_ratio(report)
                job.payload = {**job.payload, "import_report": report}
            fail_job(db, job, code, error)
            db.commit()


def export_file(job_id, dataset_id, payload, db_factory, analytics, settings, heartbeat):
    # Web exports are bounded independently of training snapshots.
    root = settings.instance_dir / "exports"
    root.mkdir(parents=True, exist_ok=True)
    path = root / f"{job_id}.csv"
    p = {"dataset": dataset_id}
    where = "dataset_id={dataset:String}"
    for key, clause in [
        ("keyword", "(user_id={keyword:String} OR item_id={keyword:String})"),
        ("behavior", "behavior_type={behavior:String}"),
        ("from", "event_date>={from:Date}"),
        ("to", "event_date<={to:Date}"),
    ]:
        if payload.get(key):
            p[key] = payload[key]
            where += " AND " + clause
    count = 0
    try:
        with path.open("w", encoding="utf-8-sig", newline="") as target, analytics.client() as client:
            writer = csv.writer(target)
            writer.writerow(["user_id", "item_id", "category_id", "behavior_type", "timestamp"])
            with client.query_rows_stream(
                f"SELECT user_id,item_id,category_id,behavior_type,event_time_ms FROM behavior_events WHERE {where} ORDER BY event_date,user_id,event_time_ms,sequence LIMIT 1000001",
                parameters=p,
            ) as stream:
                for row in stream:
                    count += 1
                    if count > 1000000:
                        raise ImportValidationError("导出超过 100 万条，请缩小筛选范围；训练请使用原始数据文件")
                    writer.writerow([("'" + str(v)) if str(v).startswith(("=", "+", "-", "@")) else v for v in row])
                    if count % 10000 == 0:
                        heartbeat(count)
        with db_factory() as db:
            job = db.get(Job, job_id, with_for_update=True)
            if job.status != "running":
                raise ImportValidationError("任务已被结束，不发布导出文件")
            job.status, job.processed_rows, job.updated_at = "ready", count, now()
            audit(db, job.created_by, "数据管理", "导出完成", f"{job_id}；{count} 条")
            db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise


def publish_worker_health(db_factory, training, worker_id, assignment, stop):
    last_recovery = float("-inf")
    while not stop.is_set():
        try:
            worker_heartbeat(db_factory, training, worker_id, job_id=assignment["job_id"])
        except Exception:
            logger.exception("Worker heartbeat unavailable")
        else:
            tick = time.monotonic()
            if tick - last_recovery >= 30:
                last_recovery = tick
                try:
                    if recovered := recover_abandoned_jobs(db_factory, training=training):
                        logger.info("Recovered %s interrupted jobs", recovered)
                except Exception:
                    logger.exception("Interrupted job recovery unavailable")
        stop.wait(10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--training", action="store_true", help="Process only model training jobs")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = Settings()
    database, analytics = Database(settings), Analytics(settings)
    logger.info("Worker ready (%s jobs)", "training" if args.training else "import/export")
    worker_id = uuid4().hex
    stop = Event()
    assignment = {"job_id": None}
    Thread(
        target=publish_worker_health, args=(database.session, args.training, worker_id, assignment, stop), daemon=True
    ).start()
    try:
        while True:
            try:
                job_id = claim(database.session, training=args.training, worker_id=worker_id)
                if job_id:
                    assignment["job_id"] = job_id
                    try:
                        run_job(job_id, database.session, analytics, settings)
                    finally:
                        assignment["job_id"] = None
                else:
                    time.sleep(1)
            except Exception:
                logger.exception("Queue unavailable; retrying")
                time.sleep(5)
    except KeyboardInterrupt:
        return
    finally:
        stop.set()


if __name__ == "__main__":
    main()
