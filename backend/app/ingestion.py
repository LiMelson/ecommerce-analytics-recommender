"""Map uploaded tabular data to the behavior schema and report rejected rows."""

import csv
import io
import json
from contextlib import contextmanager
from datetime import datetime
from itertools import islice

from .importing import COLUMNS, REQUIRED, ImportValidationError, check_columns, parse_record

ALIASES = {
    "user_id": ("uid", "用户id", "用户编号"),
    "item_id": ("product_id", "sku_id", "商品id", "商品编号"),
    "category_id": ("cate_id", "类目id", "商品类别id"),
    "behavior_type": ("event_type", "behavior", "行为类型", "事件类型"),
    "timestamp": ("event_time", "行为时间", "时间戳"),
}
EVENTS = {
    "view": "pv",
    "click": "pv",
    "浏览": "pv",
    "点击": "pv",
    "favorite": "fav",
    "collect": "fav",
    "收藏": "fav",
    "add_to_cart": "cart",
    "加购": "cart",
    "purchase": "buy",
    "购买": "buy",
}
MAX_BAD_ROWS = 100
MAX_BAD_RATIO = 0.05


def new_import_report(options):
    return {
        "read": 0,
        "written": 0,
        "rejected": 0,
        "examples": [],
        "mapping": {},
        "canonical": False,
        "reason_counts": {},
        "rejected_ratio": 0.0,
        "scan_complete": False,
        "has_reject_file": False,
        "max_bad_rows": options.get("max_bad_rows", MAX_BAD_ROWS) if options.get("skip_invalid") else 0,
        "max_bad_ratio": options.get("max_bad_ratio", MAX_BAD_RATIO) if options.get("skip_invalid") else 0.0,
    }


def import_reject_path(settings, job_id):
    return settings.instance_dir / "import-rejects" / f"{job_id}.csv"


@contextmanager
def reject_writer(path):
    # Create a report only after the first bad record, and stream it to bound memory usage.
    handle, writer = None, None

    def log_rejection(line, raw, error):
        nonlocal handle, writer
        if writer is None:
            path.parent.mkdir(parents=True, exist_ok=True)
            handle = path.open("x", encoding="utf-8-sig", newline="")
            writer = csv.writer(handle)
            writer.writerow(("record_number", "error_code", "error_message", "source_record"))
        # Keep the whole source record inside one JSON cell. Source values cannot start a spreadsheet formula.
        source = json.dumps(list(raw.items()), ensure_ascii=False, default=str, separators=(",", ":"))
        writer.writerow((line, error.reason, str(error), source))

    try:
        yield log_rejection
    finally:
        if handle is not None:
            handle.close()


@contextmanager
def tabular(stream, suffix, batch_size):
    if suffix == ".parquet":
        import pyarrow as pa
        import pyarrow.parquet as pq

        try:
            parquet = pq.ParquetFile(stream)
            yield (
                parquet.schema_arrow.names,
                (row for batch in parquet.iter_batches(batch_size=batch_size) for row in batch.to_pylist()),
            )
        except (pa.ArrowInvalid, OSError):
            raise ImportValidationError("无法读取 Parquet 文件，请检查文件是否完整") from None
    else:
        csv.field_size_limit(1024 * 1024)
        text = io.TextIOWrapper(stream, encoding="utf-8-sig", newline="")
        try:
            reader = csv.DictReader(text, strict=True)
            yield reader.fieldnames or [], reader
        except (csv.Error, UnicodeDecodeError):
            raise ImportValidationError("CSV 格式无效，需要 UTF-8 编码和有效表头") from None
        finally:
            text.detach()


def suggest_columns(columns):
    if not columns or len(columns) > 256 or any(not col.strip() or len(col) > 128 for col in columns):
        raise ImportValidationError("表头为空、列名无效或列数超过 256")
    if len({col.strip().casefold() for col in columns}) != len(columns):
        raise ImportValidationError("表头含重复列，请修改源文件后再导入")
    suggested = {}
    for field, aliases in ALIASES.items():
        matches = [col for col in columns if col.strip().casefold() in (field, *aliases)]
        if len(matches) == 1:
            suggested[field] = matches[0]
    return suggested


def inspect_source(stream, suffix):
    with tabular(stream, suffix, 20) as (columns, rows):
        suggested = suggest_columns(columns)
        sample = [
            {col: str(row[col])[:120] if row.get(col) is not None else "" for col in columns} for row in islice(rows, 3)
        ]
        return {"columns": columns, "mapping": suggested, "sample": sample}


def resolve_mapping(columns, overrides):
    mapping = suggest_columns(columns)
    if set(overrides) - COLUMNS or any(col and col not in columns for col in overrides.values()):
        raise ImportValidationError("字段映射包含源文件中不存在的列")
    mapping.update(overrides)
    mapping = {field: col for field, col in mapping.items() if col}
    missing = [field for field in ALIASES if field in REQUIRED and field not in mapping]
    if missing:
        raise ImportValidationError(f"缺少或无法唯一识别字段：{', '.join(missing)}。请检查表头或手动选择映射。")
    if len(set(mapping.values())) != len(mapping):
        raise ImportValidationError("同一列不能映射给多个目标字段")
    return mapping


def normalize_row(raw, mapping, line):
    if None in raw:
        raise ImportValidationError(f"第 {line} 条：列数与表头不一致", "row_shape")
    if any(raw.get(col) is None for field, col in mapping.items() if field in REQUIRED):
        raise ImportValidationError(f"第 {line} 条：缺少必需字段值", "required")
    row = {field: raw[col] for field, col in mapping.items()}
    row = {key: value.strip() if isinstance(value, str) else value for key, value in row.items()}
    behavior = str(row["behavior_type"]).casefold()
    row["behavior_type"] = EVENTS.get(behavior, behavior)
    timestamp = row["timestamp"]
    if isinstance(timestamp, datetime):
        row["timestamp"] = timestamp.isoformat()
    elif isinstance(timestamp, str) and timestamp.upper().endswith(" UTC"):
        row["timestamp"] = timestamp[:-4] + "+00:00"
    return parse_record(row, line)


def cleaned_records(path, batch_size, options, report, log_rejection):
    with path.open("rb") as stream, tabular(stream, path.suffix.lower(), batch_size) as (columns, rows):
        mapping = resolve_mapping(columns, options.get("mapping", {}))
        report["mapping"] = mapping
        report["canonical"] = set(columns) <= COLUMNS and mapping == {col: col for col in columns}
        for line, raw in enumerate(rows, 1):
            report["read"] = line
            try:
                record = normalize_row(raw, mapping, line)
            except ImportValidationError as exc:
                report["rejected"] += 1
                counts = report["reason_counts"]
                counts[exc.reason] = counts.get(exc.reason, 0) + 1
                if len(report["examples"]) < 10:
                    report["examples"].append(str(exc))
                log_rejection(line, raw, exc)
                report["has_reject_file"] = True
                if not options.get("skip_invalid"):
                    raise
                if report["rejected"] > report["max_bad_rows"]:
                    raise ImportValidationError(
                        f"坏行超过允许的 {report['max_bad_rows']} 条，已停止导入。请下载错误明细并修复源文件。"
                    ) from None
                continue
            yield line, record
        report["scan_complete"] = True


def check_import_quality(report):
    update_rejected_ratio(report)
    if report["rejected_ratio"] > report["max_bad_ratio"]:
        raise ImportValidationError(
            f"坏行占比 {report['rejected_ratio']:.1%} 超过允许的 {report['max_bad_ratio']:.1%}。"
            "请下载错误明细并修复源文件。"
        )


def update_rejected_ratio(report):
    report["rejected_ratio"] = report["rejected"] / report["read"] if report["read"] else 0.0


def validate_source(path, batch_size, options):
    with path.open("rb") as stream, tabular(stream, path.suffix.lower(), batch_size) as (columns, _):
        if options.get("clean"):
            return resolve_mapping(columns, options.get("mapping", {}))
        check_columns(columns)
        return None
