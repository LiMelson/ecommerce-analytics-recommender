"""Private, expiring browser uploads that can be previewed before queueing."""

import json
import logging
import re
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

from fastapi import HTTPException

from .importing import inbox_directory

UPLOAD_TTL_SECONDS = 2 * 60 * 60
SUPPORTED_SUFFIXES = (".csv", ".parquet")
logger = logging.getLogger(__name__)


def receive_upload(file, root, limit_mb):
    filename = Path((file.filename or "").replace("\\", "/")).name
    suffix = Path(filename).suffix.lower()
    path = None
    size = 0
    try:
        if suffix not in SUPPORTED_SUFFIXES:
            raise HTTPException(422, "只接受 CSV 或 Parquet 文件")
        if len(filename) > 200:
            filename = filename[: 200 - len(suffix)] + suffix
        path = root / f"{uuid.uuid4().hex}{suffix}"
        limit = limit_mb * 1024 * 1024
        if file.size is not None and file.size > limit:
            raise HTTPException(413, f"网页上传上限 {limit_mb} MB，更大的文件请使用服务器文件导入")
        root.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as target:
            for chunk in iter(lambda: file.file.read(1024 * 1024), b""):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"网页上传上限 {limit_mb} MB，更大的文件请使用服务器文件导入")
                target.write(chunk)
        if not size:
            raise HTTPException(422, "文件为空")
    except Exception:
        if path is not None:
            path.unlink(missing_ok=True)
        raise
    finally:
        file.file.close()
    return path, filename


def stage_upload(settings, owner, file, inspect):
    root = inbox_directory(settings, owner) / ".previews"
    if root.is_dir():
        _prune_expired(root)
    path, filename = receive_upload(file, root, settings.upload_limit_mb)
    metadata = path.with_suffix(".json")
    try:
        with path.open("rb") as source:
            preview = inspect(source, path.suffix)
        metadata.write_text(json.dumps({"filename": filename}), encoding="utf-8")
    except Exception:
        metadata.unlink(missing_ok=True)
        path.unlink(missing_ok=True)
        raise
    return {**preview, "upload_id": path.stem}


def staged_upload(settings, owner, upload_id):
    root = inbox_directory(settings, owner) / ".previews"
    metadata = root / f"{upload_id}.json"
    if not re.fullmatch(r"[0-9a-f]{32}", upload_id):
        raise HTTPException(404, "暂存文件不存在或已过期，请重新选择文件")
    try:
        if metadata.stat().st_mtime < time.time() - UPLOAD_TTL_SECONDS:
            raise FileNotFoundError(metadata)
        filename = json.loads(metadata.read_text(encoding="utf-8"))["filename"]
        suffix = Path(filename).suffix.lower()
        if suffix not in SUPPORTED_SUFFIXES:
            raise ValueError("invalid stored upload extension")
        path = root / f"{upload_id}{suffix}"
        if not path.is_file() or path.resolve().parent != root.resolve():
            raise FileNotFoundError(path)
    except (OSError, KeyError, ValueError, TypeError):
        raise HTTPException(404, "暂存文件不存在或已过期，请重新选择文件") from None
    return path, filename


@contextmanager
def consume_upload(path):
    root = path.parent.parent / ".uploads"
    root.mkdir(parents=True, exist_ok=True)
    destination = root / path.name
    try:
        # Moving removes the preview atomically; a second submission cannot queue the same file.
        path.rename(destination)
    except FileNotFoundError:
        raise HTTPException(409, "暂存文件已被使用，请重新选择文件") from None
    try:
        yield destination
    except Exception:
        destination.rename(path)
        raise
    else:
        try:
            path.with_suffix(".json").unlink(missing_ok=True)
        except OSError:
            logger.warning("Unable to remove used upload metadata", exc_info=True)


def _prune_expired(root):
    cutoff = time.time() - UPLOAD_TTL_SECONDS
    for path in root.iterdir():
        if path.suffix in (*SUPPORTED_SUFFIXES, ".json") and re.fullmatch(r"[0-9a-f]{32}", path.stem):
            try:
                if path.stat().st_mtime < cutoff:
                    path.unlink(missing_ok=True)
            except OSError:
                # Another worker may already have consumed the preview.
                continue
