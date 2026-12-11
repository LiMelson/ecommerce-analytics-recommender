from conftest import TEST_PASSWORD
from fastapi.testclient import TestClient

from app.models import AppSetting, Dataset, ModelVersion


def test_candidate_training_preserves_active_model_and_versions_can_rollback(admin, app):
    with app.state.db.session() as db:
        dataset = Dataset(name="测试数据", filename="test.csv", status="ready", created_by="admin")
        db.add(dataset)
        db.flush()
        dataset_id = dataset.id
        db.get(AppSetting, "active_dataset").value = dataset_id
        db.commit()

    for version in ("v1", "v2"):
        result = admin.post(
            "/api/v1/models",
            json={"id": version, "name": version, "dataset_id": dataset_id},
        )
        assert result.status_code == 201
    assert admin.post("/api/v1/models/v1/activate").status_code == 200
    route = f"/api/v1/datasets/{dataset_id}"
    assert admin.post(f"{route}/train").status_code == 409
    candidate = admin.post(f"{route}/train?candidate=true")
    assert candidate.status_code == 202
    assert admin.post(f"{route}/train?candidate=true").json()["id"] == candidate.json()["id"]
    state = admin.get("/api/v1/models/active").json()
    assert state["model"]["id"] == "v1"
    assert state["training_job"]["id"] == candidate.json()["id"]
    versions = admin.get(f"{route}/models").json()
    assert versions["active_model_id"] == "v1"
    assert {item["id"] for item in versions["items"]} == {"v1", "v2"}

    assert admin.post("/api/v1/models/v2/activate").status_code == 200
    assert admin.get(f"{route}/models").json()["active_model_id"] == "v2"
    assert admin.post("/api/v1/models/v1/activate").status_code == 200
    assert admin.get(f"{route}/models").json()["active_model_id"] == "v1"

    with TestClient(app) as analyst:
        registration = analyst.post(
            "/api/v1/auth/register", json={"username": "analyst", "name": "分析员", "password": TEST_PASSWORD}
        )
        assert registration.status_code == 201
        analyst.headers["X-CSRF-Token"] = registration.json()["csrf_token"]
        with app.state.db.session() as db:
            private_dataset = Dataset(name="私人数据", filename="test.csv", status="ready", created_by="analyst")
            db.add(private_dataset)
            db.flush()
            private_id = private_dataset.id
            db.add(ModelVersion(id="private-v2", name="候选版本", dataset_id=private_id, created_by="analyst"))
            db.commit()
        assert analyst.post(f"/api/v1/datasets/{private_id}/activate").status_code == 200
        assert analyst.post("/api/v1/models/private-v2/activate").status_code == 200
        assert analyst.get("/api/v1/models/active").json()["model"]["id"] == "private-v2"
        assert analyst.post("/api/v1/models/v1/activate").status_code == 404
        assert admin.post("/api/v1/models/private-v2/activate").status_code == 404
