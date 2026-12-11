import csv
import io
from contextlib import contextmanager

import httpx
from conftest import TEST_PASSWORD, login
from fastapi.testclient import TestClient

from app.models import AppSetting, Dataset


def test_history_preserves_prediction_and_is_private(admin, app, monkeypatch):
    with app.state.db.session() as db:
        source = Dataset(name="训练样本", filename="events.csv", status="ready", created_by="admin")
        separate = Dataset(name="另一份样本", filename="other.csv", status="ready", created_by="admin")
        db.add_all([source, separate])
        db.flush()
        db.get(AppSetting, "active_dataset").value = source.id
        db.commit()
    app.state.settings.recommender_url = "http://fixture.test/predict"
    assert (
        admin.post("/api/v1/models", json={"id": "fixture", "name": "测试模型", "dataset_id": source.id}).status_code
        == 201
    )
    assert admin.post("/api/v1/models/fixture/activate").status_code == 200

    @contextmanager
    def predict(*args, json, **kwargs):
        result = {
            **{k: json[k] for k in ("dataset_id", "model_version", "user_id")},
            "items": [{"item_id": "=001", "rank": 1, "score": 0.87, "reason": "候选相似"}],
        }
        yield httpx.Response(200, request=httpx.Request("POST", "http://fixture.test/predict"), json=result)

    monkeypatch.setattr("app.api.httpx.stream", predict)
    response = admin.get("/api/v1/recommendations", params={"user_id": " +userid", "dataset_id": source.id})
    assert response.status_code == 200, response.text
    result = response.json()
    run_id = result["run_id"]
    prefix = f"/api/v1/recommendations/history/{run_id}"
    listing = admin.get("/api/v1/recommendations/history", params={"dataset_id": source.id}).json()
    assert listing["total"] == 1 and listing["items"][0]["id"] == run_id
    assert admin.get("/api/v1/recommendations/history", params={"dataset_id": separate.id}).json()["total"] == 0
    detail = admin.get(prefix).json()
    assert detail["items"] == result["items"] and detail["feedback"] is None
    assert admin.patch(prefix, json={"feedback": "purchase"}).status_code == 422
    feedback = admin.patch(prefix, json={"feedback": "helpful"}).json()
    assert feedback["feedback"] == "helpful" and feedback["reviewed_at"] is not None
    assert admin.patch(prefix, json={"feedback": "helpful"}).json() == feedback

    download = admin.get(prefix + "/export")
    assert download.status_code == 200 and download.content.startswith(b"\xef\xbb\xbf")
    exported = next(csv.DictReader(io.StringIO(download.content.decode("utf-8-sig"))))
    assert exported["item_id"] == "'=001"
    assert exported["user_id"] == "'+userid"
    assert exported["manual_review"] == "helpful"
    cleared = admin.patch(prefix, json={"feedback": None}).json()
    assert cleared["feedback"] is None and cleared["reviewed_at"] is None

    assert (
        admin.post(
            "/api/v1/accounts",
            json={"username": "another_admin", "name": "另一个管理员", "password": TEST_PASSWORD, "role_id": "admin"},
        ).status_code
        == 201
    )
    with TestClient(app) as other:
        login(other, "another_admin")
        assert other.get("/api/v1/recommendations/history", params={"dataset_id": source.id}).status_code == 404
        assert other.get(prefix).status_code == 404
        assert other.patch(prefix, json={"feedback": "unhelpful"}).status_code == 404
        assert other.get(prefix + "/export").status_code == 404
