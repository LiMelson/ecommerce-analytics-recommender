"""Website training jobs and the deployed model for an owned dataset."""

import json
import logging
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from sqlalchemy import select

from .common import workspace_setting
from .config import ROOT
from .importing import ImportValidationError
from .models import AppSetting, Dataset, Job, ModelVersion, audit, now

logger = logging.getLogger(__name__)
WEBSITE_MODEL_ID = re.compile(r"itemcf_[a-f0-9]{32}")


def deployed_model(db, dataset, *, lock=False):
    setting = db.get(AppSetting, f"model:{dataset.id}", with_for_update=lock)
    if setting is None:
        setting = workspace_setting(db, dataset.created_by, "active_model")
    model = db.get(ModelVersion, setting.value) if setting and setting.value else None
    return model if model and model.dataset_id == dataset.id else None


def deploy_model(db, dataset, model_id):
    key = f"model:{dataset.id}"
    setting = db.get(AppSetting, key, with_for_update=True)
    if setting is None:
        db.add(AppSetting(key=key, value=model_id))
    else:
        setting.value = model_id


def training_job(db, dataset_id, *, lock=False):
    query = (
        select(Job)
        .where(Job.dataset_id == dataset_id, Job.kind == "train")
        .order_by(Job.status.in_(("queued", "running")).desc(), Job.created_at.desc(), Job.id.desc())
        .limit(1)
    )
    return db.scalar(query.with_for_update() if lock else query)


def enqueue_training(db, dataset, *, related_job_id=None):
    payload = {"related_job_id": related_job_id} if related_job_id else {}
    job = Job(kind="train", dataset_id=dataset.id, created_by=dataset.created_by, payload=payload)
    db.add(job)
    audit(db, dataset.created_by, "智能推荐", "提交训练任务", f"数据集 {dataset.id}")
    if related_job_id:
        db.flush()
    return job


def train_job(job_id, db_factory, analytics, settings, heartbeat):
    with db_factory() as db:
        job = db.get(Job, job_id)
        dataset = db.get(Dataset, job.dataset_id)
        if dataset.status != "ready":
            raise ImportValidationError("数据集尚未入库")
        dataset_id, rows = dataset.id, dataset.row_count
    version = f"itemcf_{job_id}"
    root = (settings.instance_dir / "recommendation").resolve()
    root.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="training-", dir=root) as temporary:
        staging = Path(temporary)
        snapshot, output = staging / "events.parquet", staging / "model"
        heartbeat(stage="snapshot", total_rows=rows)
        started = perf_counter()
        if analytics.write_training_snapshot(dataset_id, snapshot, heartbeat) != rows:
            raise ImportValidationError("训练快照行数与已入库数据不一致")
        snapshot_seconds = round(perf_counter() - started, 3)
        heartbeat(stage="training")
        command = [
            str(settings.recommender_python or sys.executable),
            "-X",
            "utf8",
            "-m",
            "recommendation.website_train",
            str(snapshot),
            str(output),
            dataset_id,
            version,
            str(rows),
        ]
        try:
            with subprocess.Popen(command, cwd=ROOT.parent, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
                try:
                    while True:
                        try:
                            stdout, stderr = process.communicate(timeout=5)
                            break
                        except subprocess.TimeoutExpired:
                            heartbeat()
                finally:
                    if process.poll() is None:
                        process.kill()
                if process.returncode:
                    logger.error(
                        "Recommendation training failed for %s: %s", job_id, stderr.decode("utf-8", "replace")[-3000:]
                    )
                    raise ImportValidationError("模型训练失败，请查看训练日志后重试")
        except OSError:
            raise ImportValidationError("无法启动模型训练，请检查推荐 Python 环境") from None
        metrics = json.loads(stdout)
        metrics["snapshot_seconds"] = snapshot_seconds
        if metrics["training_rows"] != rows or not (output / "registry.json").is_file():
            raise ImportValidationError("训练产物与数据集不一致")
        heartbeat(stage="publishing")
        destination = root / dataset_id / version
        destination.parent.mkdir(exist_ok=True)
        with db_factory() as db:
            dataset = db.get(Dataset, dataset_id, with_for_update=True)
            job = db.get(Job, job_id, with_for_update=True)
            if job.status != "running" or dataset.status != "ready":
                raise ImportValidationError("任务已被结束，训练结果未发布")
            output.rename(destination)
            db.add(
                ModelVersion(
                    id=version,
                    dataset_id=dataset_id,
                    name="ItemCF 个性化推荐",
                    metrics=metrics,
                    note="固定参数训练，包含同数据集的热门兜底",
                    created_by=dataset.created_by,
                )
            )
            if deployed_model(db, dataset) is None:
                deploy_model(db, dataset, version)
            job.status, job.processed_rows, job.updated_at = "ready", rows, now()
            job.payload = {**job.payload, "model_version": version, "stage": "ready"}
            audit(db, dataset.created_by, "智能推荐", "训练完成", f"数据集 {dataset_id}；模型 {version}")
            db.commit()
