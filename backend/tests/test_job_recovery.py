from pathlib import Path

import pytest
from conftest import TEST_PASSWORD, login
from fastapi.testclient import TestClient

from app.job_recovery import INTERRUPTED_AFTER, recover_abandoned_jobs
from app.models import AppSetting, Dataset, Job, now
from app.operations import worker_heartbeat, worker_key
from app.worker import claim, run_job

SOURCE = b"user_id,item_id,category_id,behavior_type,timestamp\nu,p,c,pv,1793462400\n"


def upload(client, content=SOURCE):
    reply = client.post("/api/v1/datasets/import", files={"file": ("source.csv", content)})
    assert reply.status_code == 202, reply.text
    return reply.json()["job"]


def set_stale(app, job_id):
    with app.state.db.session() as db:
        job = db.get(Job, job_id)
        job.updated_at = now() - INTERRUPTED_AFTER - 1
        db.commit()


@pytest.mark.parametrize("process_reassigned", [False, True])
def test_auto_recovery_only_ends_jobs_without_live_assignment(app, admin, process_reassigned):
    worker_id = "f" * 32
    job = upload(admin)
    assert claim(app.state.db.session, worker_id=worker_id) == job["id"]
    worker_heartbeat(app.state.db.session, training=False, worker_id=worker_id, job_id=job["id"])
    set_stale(app, job["id"])
    assert recover_abandoned_jobs(app.state.db.session) == 0
    assert admin.post(f"/api/v1/jobs/{job['id']}/recover").status_code == 409

    if process_reassigned:
        worker_heartbeat(app.state.db.session, training=False, worker_id=worker_id, job_id="b" * 32)
    else:
        with app.state.db.session() as db:
            db.get(AppSetting, worker_key(worker_id)).value = f"{now() - INTERRUPTED_AFTER - 1}:{job['id']}"
            db.commit()
        worker_heartbeat(app.state.db.session, training=False, worker_id="a" * 32)
    assert recover_abandoned_jobs(app.state.db.session, training=True) == 0
    assert recover_abandoned_jobs(app.state.db.session) == 1
    assert recover_abandoned_jobs(app.state.db.session) == 0
    result = admin.get(f"/api/v1/jobs/{job['id']}").json()
    assert (result["status"], result["dataset_status"], result["failure_code"]) == ("failed", "failed", "interrupted")
    assert result["can_retry"]


def test_retry_import_uses_fresh_dataset_and_respects_later_selection(app, admin):
    original = upload(admin)
    written = {}

    class Analytics:
        def insert(self, rows):
            for dataset_id, _, *record in rows:
                written.setdefault(dataset_id, []).append(record)

        def summarize(self, dataset_id, heartbeat):
            if dataset_id == original["dataset_id"]:
                raise RuntimeError("ClickHouse unavailable after partial write")
            return {"start_ms": 1793462400000, "end_ms": 1793462400000}

    analytics = Analytics()
    assert claim(app.state.db.session) == original["id"]
    run_job(original["id"], app.state.db.session, analytics, app.state.settings)
    assert admin.get(f"/api/v1/jobs/{original['id']}").json()["failure_code"] == "operational"
    with app.state.db.session() as db:
        selected = Dataset(created_by="admin", status="ready", name="Selected", filename="selected.csv")
        db.add(selected)
        db.flush()
        db.get(AppSetting, "active_dataset").value = selected.id
        db.commit()

    reply = admin.post(f"/api/v1/jobs/{original['id']}/retry")
    assert reply.status_code == 202, reply.text
    retry = reply.json()
    assert retry["retry_of"] == original["id"]
    assert retry["dataset_id"] != original["dataset_id"]
    assert admin.post(f"/api/v1/jobs/{original['id']}/retry").json()["id"] == retry["id"]
    assert admin.get(f"/api/v1/jobs/{original['id']}").json()["retry_job_id"] == retry["id"]
    assert claim(app.state.db.session) == retry["id"]
    run_job(retry["id"], app.state.db.session, analytics, app.state.settings)
    final = admin.get(f"/api/v1/jobs/{retry['id']}").json()
    assert final["status"] == "ready", final
    assert final["related_job_id"]
    assert admin.get("/api/v1/datasets/active").json()["dataset"]["id"] == selected.id
    assert set(written) == {original["dataset_id"], retry["dataset_id"]}
    assert all(len(rows) == 1 for rows in written.values())


def test_retry_source_must_be_unchanged_and_owner_scoped(app, admin):
    original = upload(admin)
    assert claim(app.state.db.session) == original["id"]
    set_stale(app, original["id"])
    assert recover_abandoned_jobs(app.state.db.session) == 0
    assert admin.post(f"/api/v1/jobs/{original['id']}/recover").status_code == 200
    with app.state.db.session() as db:
        source = Path(db.get(Job, original["id"]).payload["path"])
    source.write_bytes(SOURCE + SOURCE)
    reply = admin.post(f"/api/v1/jobs/{original['id']}/retry")
    assert reply.status_code == 409
    assert "重新上传" in reply.text
    assert admin.get("/api/v1/datasets").json()["total"] == 1

    assert (
        admin.post(
            "/api/v1/accounts",
            json={"username": "second-admin", "name": "Second Admin", "role_id": "admin", "password": TEST_PASSWORD},
        ).status_code
        == 201
    )
    with TestClient(app) as other:
        login(other, "second-admin")
        assert other.post(f"/api/v1/jobs/{original['id']}/retry").status_code == 404


def test_invalid_data_requires_a_new_upload(app, admin):
    job = upload(admin, SOURCE.replace(b",pv,", b",unknown,"))
    assert claim(app.state.db.session) == job["id"]
    run_job(job["id"], app.state.db.session, app.state.analytics, app.state.settings)
    result = admin.get(f"/api/v1/jobs/{job['id']}").json()
    assert result["failure_code"] == "validation"
    assert not result["can_retry"]
    assert admin.post(f"/api/v1/jobs/{job['id']}/retry").status_code == 409


def test_export_retry_reuses_original_filters(app, admin):
    with app.state.db.session() as db:
        dataset = Dataset(created_by="admin", status="ready", name="Sample", filename="source.csv")
        db.add(dataset)
        db.flush()
        db.get(AppSetting, "active_dataset").value = dataset.id
        db.commit()
    original = admin.post("/api/v1/behaviors/export?keyword=u&behavior=pv&from_day=2026-11-01&to_day=2026-11-02").json()
    assert claim(app.state.db.session) == original["id"]
    run_job(original["id"], app.state.db.session, app.state.analytics, app.state.settings)
    reply = admin.post(f"/api/v1/jobs/{original['id']}/retry")
    assert reply.status_code == 202, reply.text
    retry = reply.json()
    assert retry["id"] == admin.post(f"/api/v1/jobs/{original['id']}/retry").json()["id"]
    with app.state.db.session() as db:
        payload = db.get(Job, retry["id"]).payload
    assert retry["dataset_id"] == original["dataset_id"]
    assert payload == {
        "keyword": "u",
        "behavior": "pv",
        "from": "2026-11-01",
        "to": "2026-11-02",
        "retry_of": original["id"],
    }
