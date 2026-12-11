from contextlib import contextmanager

import httpx
import pytest

from app.models import AppSetting, Dataset


@pytest.mark.parametrize("matches_binding", [False, True])
def test_provider_contract_versions_and_fixed_configuration(admin, app, monkeypatch, matches_binding):
    verified_hash = "a" * 64
    training_id = "local-parquet-sha256-" + "b" * 64
    app.state.settings.recommender_dataset_bindings = {verified_hash: training_id}
    with app.state.db.session() as db:
        dataset = Dataset(
            name="test",
            filename="test.csv",
            status="ready",
            created_by="admin",
            sha256=verified_hash if matches_binding else "c" * 64,
        )
        db.add(dataset)
        db.flush()
        db.get(AppSetting, "active_dataset").value = dataset.id
        db.commit()
        dataset_id = dataset.id
    expected_provider_id = training_id if matches_binding else dataset_id
    admin.post("/api/v1/models", json={"id": "bpr_v1", "name": "组员模型", "dataset_id": dataset_id})
    admin.post("/api/v1/models/bpr_v1/activate")
    app.state.settings.recommender_url = "http://provider.test/predict"
    result = {
        "user_id": "u1",
        "dataset_id": expected_provider_id,
        "model_version": "bpr_v1",
        "items": [{"item_id": "p1", "category_id": "c1", "rank": 1, "score": 2.1, "reason": "测试夹具"}],
    }

    @contextmanager
    def fake_stream(method, url, **kwargs):
        assert method == "POST"
        assert kwargs["json"] == {
            "user_id": "u1",
            "dataset_id": expected_provider_id,
            "model_version": "bpr_v1",
            "limit": 10,
        }
        yield httpx.Response(200, json=result, request=httpx.Request(method, url))

    monkeypatch.setattr("app.api.httpx.stream", fake_stream)
    response = admin.get("/api/v1/recommendations?user_id=u1")
    assert response.status_code == 200
    assert response.json()["dataset_id"] == dataset_id
    assert response.json()["items"][0]["score"] == 2.1
    result["dataset_id"] = "different-version"
    assert admin.get("/api/v1/recommendations?user_id=u1").status_code == 502
    result["dataset_id"] = expected_provider_id
    result["items"][0]["rank"] = 2
    assert admin.get("/api/v1/recommendations?user_id=u1").status_code == 502
