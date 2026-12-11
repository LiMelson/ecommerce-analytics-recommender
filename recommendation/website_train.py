"""Fit the fixed website ItemCF recipe on a normalized behavior snapshot."""

import argparse
import json
from dataclasses import asdict
from pathlib import Path
from time import perf_counter

import pandas as pd

from .assets import save_asset
from .benchmark import BenchmarkStage, HistoryBands, evaluate, time_boundaries
from .engine import RecommendationEngine
from .itemcf import ItemCFConfig, ItemCFModel
from .popular import PopularModel
from .run import _code_sha256, _peak_rss_mib
from .sample import sha256_file

COLUMNS = ("user_id", "item_id", "category_id", "behavior_type", "event_time")
CONFIG = ItemCFConfig(neighbors=80, block_rows=256, max_history=100)


def evaluate_holdout(events, metadata):
    """Compare the fixed recipes on the same purchase labels and candidate catalog."""
    start = events["event_time"].min()
    end = events["event_time"].max() + pd.Timedelta(milliseconds=1)
    boundaries = time_boundaries(start, end)
    fit = events.loc[events["event_time"].lt(boundaries[2])]
    target = events.loc[events["event_time"].ge(boundaries[2])]
    stage = BenchmarkStage(fit, target, start, boundaries[2], end, len(fit), len(target))
    purchases = target.loc[target["behavior_type"].eq("buy"), ["user_id", "item_id"]]
    scores = {
        "evaluation_fit_rows": len(fit),
        "evaluation_target_rows": len(target),
        "evaluation_purchase_users": int(purchases["user_id"].nunique()),
        "evaluation_users": 0,
        "evaluation_cutoff_ms": stage.cutoff.value // 1_000_000,
        "evaluation_target_end_ms": stage.target_end.value // 1_000_000,
    }
    if fit.empty or purchases.empty:
        return scores

    popular = PopularModel.fit(fit, stage.cutoff, fit_start=start, **metadata)
    history = popular.history
    if not any(
        item in history.catalog and item not in history.blocked(user)
        for user, item in purchases.itertuples(index=False, name=None)
    ):
        return scores

    bands = HistoryBands.fit(fit)
    itemcf, _ = ItemCFModel.fit(fit, popular, CONFIG, model_version=metadata["model_version"])
    for name, model in (("itemcf", itemcf), ("popular", popular)):
        report = evaluate(stage, history, bands, model.rank_ids, 10)
        metrics = report["groups"]["overall"]["primary"]
        scores.update(
            {
                "evaluation_users": metrics["users"],
                f"{name}_recall_at_10": metrics["recall"],
                f"{name}_ndcg_at_10": metrics["ndcg"],
                f"{name}_coverage_at_10": report["coverage"]["primary_rate"],
            }
        )
    return scores


def build(source, output, dataset, version, expected_rows):
    source = Path(source)
    started = perf_counter()
    is_parquet = source.suffix.lower() == ".parquet"
    if is_parquet:
        events = pd.read_parquet(source, dtype_backend="pyarrow")
    else:
        events = pd.read_csv(
            source,
            dtype={**dict.fromkeys(COLUMNS[:-1], str), "event_time": "int64"},
            keep_default_na=False,
        )
    if events.empty or tuple(events.columns) != COLUMNS or len(events) != expected_rows:
        raise ValueError("Training snapshot has unexpected columns or row count")
    if is_parquet:
        if (
            not all(pd.api.types.is_string_dtype(events[name].dtype) for name in COLUMNS[:-1])
            or not pd.api.types.is_integer_dtype(events["event_time"].dtype)
            or events.isna().any(axis=None)
        ):
            raise ValueError("Training snapshot requires non-null string identifiers and integer event times")
        # Use the same frame dtypes as CSV to preserve the training content fingerprint.
        events = events.astype(dict.fromkeys(COLUMNS[:-1], str))
    events["event_time"] = pd.to_datetime(events["event_time"], unit="ms", utc=True)
    snapshot_read_seconds = round(perf_counter() - started, 3)
    code_sha = _code_sha256()
    metadata = {
        "dataset_id": dataset,
        "model_version": version,
        "sample_sha256": sha256_file(source),
        "protocol_version": "website_itemcf_v1",
        "code_sha256": code_sha,
    }
    started = perf_counter()
    metrics = evaluate_holdout(events, metadata)
    metrics["evaluation_seconds"] = round(perf_counter() - started, 3)
    started = perf_counter()
    fallback = PopularModel.fit(
        events,
        events["event_time"].max() + pd.Timedelta(milliseconds=1),
        fit_start=events["event_time"].min(),
        **metadata,
    )
    model, stats = ItemCFModel.fit(events, fallback, CONFIG, model_version=version)
    metrics.update(
        training_rows=len(events),
        catalog_items=len(fallback.ordered),
        fit_seconds=round(perf_counter() - started, 3),
        snapshot_read_seconds=snapshot_read_seconds,
        snapshot_bytes=source.stat().st_size,
    )
    output.mkdir()
    asset = output / "model.asset"
    save_asset(
        model,
        asset,
        parameters=asdict(CONFIG),
        provenance={"code_sha256": code_sha},
        summary={**stats, "website_metrics": metrics},
    )
    registry = output / "registry.json"
    registry.write_text(
        json.dumps(
            {
                "format": "recommendation-registry-v1",
                "models": {
                    version: {
                        "file": asset.name,
                        "kind": "itemcf",
                        "dataset_id": dataset,
                        "code_sha256": code_sha,
                        "sha256": sha256_file(asset),
                    },
                },
            }
        ),
        encoding="utf-8",
    )
    engine = RecommendationEngine.from_registry(registry)
    # The first request for a user with no history must have a usable catalog.
    probe = "__website_training_probe__"
    while probe in fallback.history.event_counts:
        probe += "_"
    if not engine.predict(user_id=probe, dataset_id=dataset, model_version=version)["items"]:
        raise ValueError("The trained model has no eligible catalog")
    peak = _peak_rss_mib()
    if peak is not None:
        metrics["peak_rss_mib"] = round(peak, 3)
    return metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Normalized CSV or Parquet behavior snapshot")
    parser.add_argument("output", type=Path)
    parser.add_argument("dataset")
    parser.add_argument("version")
    parser.add_argument("rows", type=int)
    args = parser.parse_args()
    print(json.dumps(build(args.source, args.output, args.dataset, args.version, args.rows)))


if __name__ == "__main__":
    main()
