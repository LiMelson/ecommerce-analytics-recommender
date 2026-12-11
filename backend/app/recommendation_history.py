"""Serializers for the recommendations actually shown and reviewed."""

import csv
from datetime import datetime, timezone
from io import StringIO


def run_summary(run):
    return {
        "id": run.id,
        "dataset_id": run.dataset_id,
        "user_id": run.user_id,
        "model_version": run.model_version,
        "created_at": run.created_at,
        "item_count": len(run.items),
        "feedback": run.feedback,
        "reviewed_at": run.reviewed_at,
    }


def spreadsheet_value(value):
    if isinstance(value, str) and (
        value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(("=", "+", "-", "@"))
    ):
        return "'" + value
    return value


def run_csv(run):
    columns = ("rank", "item_id", "item_name", "category_id", "score", "reason")
    metadata = [
        run.id,
        run.dataset_id,
        run.user_id,
        run.model_version,
        datetime.fromtimestamp(run.created_at, timezone.utc).isoformat(),
        run.feedback,
    ]
    stream = StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(("run_id", "dataset_id", "user_id", "model_version", "generated_at_utc", "manual_review", *columns))
    for item in run.items or [{}]:
        writer.writerow([spreadsheet_value(value) for value in (*metadata, *(item.get(key) for key in columns))])
    return stream.getvalue().encode("utf-8-sig")
