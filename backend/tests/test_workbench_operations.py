from contextlib import contextmanager

import httpx
from conftest import TEST_PASSWORD, login
from fastapi.testclient import TestClient

from app.models import AppSetting, Dataset, Job
from app.operations import worker_heartbeat
from app.worker import claim


def ready_dataset(app, owner="admin"):
    with app.state.db.session() as db:
        dataset = Dataset(name="源数据", filename="data.csv", status="ready", created_by=owner)
        db.add(dataset)
        db.flush()
        if owner == "admin":
            db.get(AppSetting, "active_dataset").value = dataset.id
        db.commit()
        return dataset.id


def test_operations_reports_liveness_queue_metrics_and_task_phase(admin, app):
    dataset = ready_dataset(app)
    worker_heartbeat(app.state.db.session, training=False)
    with app.state.db.session() as db:
        job = Job(kind="train", dataset_id=dataset, created_by="admin")
        db.add(job)
        db.commit()
        job_id = job.id
    assert admin.get(f"/api/v1/recommendations?dataset_id={dataset}&user_id=test").status_code == 503
    result = admin.get("/api/v1/operations").json()
    assert result["services"]["import_worker"] == "ready"
    assert result["services"]["training_worker"] == "offline"
    assert result["queue"]["queued"] == 1
    assert result["recommendations"]["errors"] == 1
    assert claim(app.state.db.session, training=True) == job_id
    task = admin.get(f"/api/v1/jobs?dataset_id={dataset}").json()["items"][0]
    assert task["dataset_name"] == "源数据"
    assert task["stage"] == "snapshot" and task["started_at"] is not None
    assert (
        admin.post(
            "/api/v1/accounts",
            json={"username": "viewer_test", "name": "访客", "password": TEST_PASSWORD, "role_id": "viewer"},
        ).status_code
        == 201
    )
    with TestClient(app) as other:
        login(other, "viewer_test")
        assert other.get("/api/v1/operations").status_code == 403


def test_catalog_enriches_rankings_and_skips_unavailable_items(admin, app, monkeypatch):
    dataset = ready_dataset(app)
    another = ready_dataset(app)
    app.state.settings.recommender_url = "http://fixture.test/predict"
    assert (
        admin.post("/api/v1/models", json={"id": "fixture", "dataset_id": another, "name": "测试模型"}).status_code
        == 201
    )
    assert admin.post("/api/v1/models/fixture/activate").status_code == 200

    def catalog_upload(dataset_id, contents):
        return admin.post(f"/api/v1/datasets/{dataset_id}/catalog", files={"file": ("catalog.csv", contents.encode())})

    response = catalog_upload(
        another, "item_id,name,image_url,available\na,测试商品,https://example.com/a.png,true\nb,已下架,,false\n"
    )
    assert response.status_code == 200 and response.json()["items"] == 2
    assert catalog_upload(another, "item_id,name,image_url\na,有误,javascript:alert(1)\n").status_code == 422
    assert catalog_upload(dataset, "item_id,name\na,其他数据的商品\n").status_code == 200

    @contextmanager
    def predict(*args, json, **kwargs):
        yield httpx.Response(
            200,
            request=httpx.Request("POST", "http://fixture.test/predict"),
            json={
                **{key: json[key] for key in ("dataset_id", "model_version", "user_id")},
                "items": [{"item_id": item, "rank": rank} for rank, item in enumerate("bac", 1)],
            },
        )

    monkeypatch.setattr("app.api.httpx.stream", predict)
    result = admin.get("/api/v1/recommendations?user_id=test").json()
    assert [(item["item_id"], item["rank"], item["item_name"]) for item in result["items"]] == [
        ("a", 1, "测试商品"),
        ("c", 2, None),
    ]
