import csv
import io
import json
import os
import time

from conftest import TEST_PASSWORD, login
from fastapi.testclient import TestClient

from app.uploads import UPLOAD_TTL_SECONDS
from app.worker import claim, run_job

CSV = "uid,product_id,event_type,event_time\nu01,p01,click,1793462400000\n"


def preview(client, text=CSV):
    response = client.post("/api/v1/datasets/inspect", files={"file": ("events.csv", text.encode())})
    assert response.status_code == 200, response.text
    return response.json()


def create_analyst(admin):
    response = admin.post(
        "/api/v1/accounts",
        json={"username": "analyst", "name": "Analyst", "role_id": "analyst", "password": TEST_PASSWORD},
    )
    assert response.status_code == 201, response.text


def submit(client, upload_id, **options):
    return client.post("/api/v1/datasets/import-staged", json={"upload_id": upload_id, **options})


def test_stage_is_private_single_use_and_mapping_errors_allow_correction(admin, app):
    upload_id = preview(admin)["upload_id"]
    create_analyst(admin)
    with TestClient(app) as another:
        login(another, "analyst")
        assert submit(another, upload_id).status_code == 404
    assert submit(admin, upload_id, mapping={"user_id": "unknown"}).status_code == 422
    queued = submit(admin, upload_id)
    assert queued.status_code == 202, queued.text
    assert queued.json()["dataset"]["filename"] == "events.csv"
    assert submit(admin, upload_id).status_code in (404, 409)
    assert admin.get("/api/v1/jobs").json()["total"] == 1


def test_stage_expires(admin, app):
    upload_id = preview(admin)["upload_id"]
    stage = app.state.settings.instance_dir / "inbox" / "accounts" / "admin" / ".previews"
    expired = time.time() - UPLOAD_TTL_SECONDS - 10
    for path in stage.glob(f"{upload_id}.*"):
        os.utime(path, (expired, expired))
    assert submit(admin, upload_id).status_code == 404
    preview(admin)
    assert list(stage.glob(f"{upload_id}.*")) == []


def test_quality_gate_blocks_training_and_reports_private_source_rows(admin, app):
    upload_id = preview(admin, CSV + "u02,p01,=unknown,1793462400000\n")["upload_id"]
    queued = submit(admin, upload_id, skip_invalid=True)
    assert queued.status_code == 202, queued.text
    job_id = claim(app.state.db.session)
    run_job(job_id, app.state.db.session, app.state.analytics, app.state.settings)
    job = admin.get(f"/api/v1/jobs/{job_id}").json()
    assert job["status"] == "failed"
    assert "超过允许的 5.0%" in job["error"]
    report = job["import_report"]
    assert report["reason_counts"] == {"behavior_type": 1}
    assert report["scan_complete"] is True
    assert report["written"] == 0
    assert report["rejected_ratio"] == 0.5
    assert report["has_reject_file"] is True
    assert claim(app.state.db.session, training=True) is None
    assert admin.get("/api/v1/datasets/active").json()["dataset"] is None
    download = admin.get(f"/api/v1/jobs/{job_id}/rejects")
    assert download.status_code == 200
    rejection = next(csv.DictReader(io.StringIO(download.content.decode("utf-8-sig"))))
    assert rejection["record_number"] == "2"
    assert rejection["error_code"] == "behavior_type"
    assert rejection["source_record"].startswith("[")
    assert ["event_type", "=unknown"] in json.loads(rejection["source_record"])
    create_analyst(admin)
    with TestClient(app) as another:
        login(another, "analyst")
        assert another.get(f"/api/v1/jobs/{job_id}/rejects").status_code == 404


def test_bad_row_count_limit_can_stop_scan_early(admin, app):
    upload_id = preview(admin, CSV + "u02,p01,pv,wrong\nu03,p01,pv,1793462400000\n")["upload_id"]
    queued = submit(admin, upload_id, skip_invalid=True, max_bad_rows=0, max_bad_ratio=1)
    assert queued.status_code == 202, queued.text
    job_id = claim(app.state.db.session)
    run_job(job_id, app.state.db.session, app.state.analytics, app.state.settings)
    job = admin.get(f"/api/v1/jobs/{job_id}").json()
    assert job["status"] == "failed"
    assert "坏行超过允许的 0 条" in job["error"]
    assert job["import_report"]["scan_complete"] is False
    assert job["import_report"]["read"] == 2
    assert job["import_report"]["reason_counts"] == {"timestamp": 1}
