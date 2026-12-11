import pyarrow as pa
import pyarrow.parquet as pq
from fastapi.testclient import TestClient

from recommendation.engine import RecommendationEngine
from recommendation.http_service import create_app
from recommendation.website_train import COLUMNS, build


def write_snapshot(path, rows):
    if path.suffix == ".csv":
        path.write_text(
            ",".join(COLUMNS) + "\n" + "".join(",".join(map(str, row)) + "\n" for row in rows), encoding="utf-8"
        )
    else:
        data = {name: values for name, values in zip(COLUMNS, zip(*rows), strict=True)}
        pq.write_table(pa.table(data), path)


def test_website_training_reports_buy_holdout_and_separate_fit_cost(tmp_path):
    rows = [
        ("u1", "seen", "c", "pv", 1793462400000),
        ("u2", "seen", "c", "pv", 1793462400001),
        ("u2", "eligible", "c", "buy", 1793462400002),
        ("u1", "eligible", "c", "buy", 1793462400100),
        ("u1", "new-catalog-item", "c", "buy", 1793462400101),
        ("u2", "eligible", "c", "buy", 1793462400102),
    ]
    dataset, version = "a" * 32, "itemcf_" + "b" * 32
    descriptions = []
    for suffix in ("csv", "parquet"):
        snapshot = tmp_path / f"events.{suffix}"
        output = tmp_path / suffix
        write_snapshot(snapshot, rows)
        metrics = build(snapshot, output, dataset, version, 6)
        assert metrics["training_rows"] == 6
        assert metrics["evaluation_fit_rows"] == 3
        assert metrics["evaluation_target_rows"] == 3
        assert metrics["evaluation_purchase_users"] == 2
        assert metrics["evaluation_users"] == 1
        assert metrics["fit_seconds"] >= 0
        assert metrics["evaluation_seconds"] >= 0
        assert metrics["snapshot_bytes"] == snapshot.stat().st_size
        assert metrics["snapshot_read_seconds"] >= 0
        assert metrics.get("peak_rss_mib", 1) > 0
        for name in ("itemcf", "popular"):
            assert metrics[f"{name}_recall_at_10"] == 1
            assert 0 < metrics[f"{name}_ndcg_at_10"] <= 1
            assert metrics[f"{name}_coverage_at_10"] == 1
        descriptions.append(RecommendationEngine.from_registry(output / "registry.json").describe(version))
    assert descriptions[0]["training_snapshot_sha256"] == descriptions[1]["training_snapshot_sha256"]


def test_new_dataset_models_are_loaded_without_restarting(tmp_path):
    with TestClient(create_app(None, tmp_path)) as client:
        for key, name, suffix in (("a", "first", "csv"), ("b", "second", "parquet")):
            dataset = key * 32
            version = "itemcf_" + key * 32
            snapshot = tmp_path / f"{name}.{suffix}"
            rows = [
                ("001", f"{name}-1", "", "pv", 1793462400000),
                ("001", f"{name}-2", "c", "buy", 1793462400001),
                ("002", f"{name}-1", "", "pv", 1793462400002),
                ("002", f"{name}-3", "c", "pv", 1793462400003),
            ]
            write_snapshot(snapshot, rows)
            (tmp_path / dataset).mkdir()
            metrics = build(snapshot, tmp_path / dataset / version, dataset, version, 4)
            assert metrics["evaluation_users"] == 0
            assert "itemcf_recall_at_10" not in metrics
            payload = {"dataset_id": dataset, "model_version": version, "user_id": "001", "limit": 10}
            result = client.post("/predict", json=payload)
            assert result.is_success, result.text
            assert {item["item_id"] for item in result.json()["items"]} == {f"{name}-1", f"{name}-3"}
            assert client.post("/predict", json={**payload, "dataset_id": "0" * 32}).status_code == 404
