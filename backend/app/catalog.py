"""Import optional display metadata and apply dataset-scoped availability."""

import csv
from io import StringIO
from urllib.parse import urlsplit

from sqlalchemy import delete, insert, select

from . import schemas as s
from .importing import ImportValidationError
from .models import CatalogItem

CATALOG_LIMIT = 20 * 1024**2
AVAILABILITY = {"": True, "1": True, "true": True, "上架": True, "0": False, "false": False, "下架": False}


def read_catalog(stream):
    try:
        data = stream.read(CATALOG_LIMIT + 1)
        if len(data) > CATALOG_LIMIT:
            raise ImportValidationError("商品目录 CSV 上限为 20 MB")
        reader = csv.DictReader(StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
        columns = reader.fieldnames or []
        if len(columns) != len(set(columns)) or not {"item_id", "name"}.issubset(columns):
            raise ImportValidationError("商品目录需要 item_id 和 name，表头不可重复")
        items = {}
        for line, row in enumerate(reader, 1):
            item_id = (row.get("item_id") or "").strip()
            name = (row.get("name") or "").strip()
            image = (row.get("image_url") or "").strip()
            availability = (row.get("available") or "").strip().lower()
            if None in row or not item_id or not name or len(item_id) > 128 or len(name) > 200:
                raise ImportValidationError(f"第 {line} 条商品的 ID、名称或列数无效")
            if item_id in items or any(ord(char) < 32 for char in item_id):
                raise ImportValidationError(f"第 {line} 条商品的 ID 重复或含无效字符")
            if image:
                parsed = urlsplit(image)
                if (
                    len(image) > 500
                    or parsed.scheme != "https"
                    or not parsed.hostname
                    or parsed.username is not None
                    or any(ord(char) <= 32 for char in image)
                ):
                    raise ImportValidationError(f"第 {line} 条商品的图片地址应为 HTTPS 链接")
            if availability not in AVAILABILITY:
                raise ImportValidationError(f"第 {line} 条商品的 available 应为 true 或 false")
            items[item_id] = {
                "item_id": item_id,
                "name": name,
                "image_url": image,
                "available": AVAILABILITY[availability],
            }
        if not items:
            raise ImportValidationError("商品目录没有商品记录")
        return list(items.values())
    except ImportValidationError:
        raise
    except (ValueError, csv.Error):
        raise ImportValidationError("商品目录格式无效，请检查 UTF-8 编码、CSV 列值和图片地址") from None


def replace_catalog(db, dataset_id, items):
    db.execute(delete(CatalogItem).where(CatalogItem.dataset_id == dataset_id))
    for offset in range(0, len(items), 1000):
        batch = items[offset : offset + 1000]
        db.execute(insert(CatalogItem), [{"dataset_id": dataset_id, **item} for item in batch])


def apply_catalog(db, dataset_id, items):
    if not items:
        return items
    metadata = {
        record.item_id: record
        for record in db.scalars(
            select(CatalogItem).where(
                CatalogItem.dataset_id == dataset_id, CatalogItem.item_id.in_([item.item_id for item in items])
            )
        )
    }
    visible = []
    for item in items:
        record = metadata.get(item.item_id)
        if record and not record.available:
            continue
        fields = {**item.model_dump(), "rank": len(visible) + 1}
        if record:
            fields.update(item_name=record.name, image_url=record.image_url or None)
        visible.append(s.CatalogRecommendationItem(**fields))
    return visible
