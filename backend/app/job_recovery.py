"""Failure classification and conservative recovery for the durable job queue."""

from sqlalchemy import select

from .models import AppSetting, Dataset, Job, audit, now
from .operations import worker_key

INTERRUPTED_AFTER = 600
OPERATIONAL_MESSAGE = "数据库或文件处理失败，请查看本地 worker 日志"


def failure_code(job):
    if job.status != "failed":
        return None
    code = (job.payload or {}).get("failure_code")
    if code:
        return code
    if job.error == OPERATIONAL_MESSAGE:
        return "operational"
    if job.error == "任务进程中断，请重新提交为新数据版本":
        return "interrupted"
    return None


def can_retry_job(job):
    return job.kind in ("import", "export") and failure_code(job) in ("interrupted", "operational")


def link_retry(db, original, retry):
    db.flush()
    original.payload = {**original.payload, "retry_job_id": retry.id}
    retry.payload = {**retry.payload, "retry_of": original.id}


def job_expired(db, job, cutoff, *, require_worker=False):
    if job.status != "running" or job.updated_at > cutoff:
        return False
    worker_id = (job.payload or {}).get("worker_id")
    if not worker_id:
        return not require_worker
    # A locking read sees worker heartbeats committed after the transaction began on MySQL.
    entry = db.scalar(select(AppSetting).where(AppSetting.key == worker_key(worker_id)).with_for_update(read=True))
    if not entry:
        return True
    heartbeat_at, _, active_job_id = entry.value.partition(":")
    return active_job_id != job.id or not heartbeat_at.isdecimal() or int(heartbeat_at) <= cutoff


def fail_job(db, job, code, error):
    job.status, job.error, job.updated_at = "failed", error[:1000], now()
    job.payload = {**job.payload, "failure_code": code}
    if job.kind == "import":
        dataset = db.get(Dataset, job.dataset_id)
        if dataset.status != "ready":
            dataset.status = "failed"
    action = "结束中断任务" if code == "interrupted" else "任务失败"
    audit(db, job.created_by, "数据管理", action, f"{job.id}：{error}", "失败")


def interrupt_job(db, job):
    message = {
        "import": "任务进程中断，可用原文件重试并生成新数据版本",
        "export": "任务进程中断，可沿用原筛选条件重试导出",
        "train": "任务进程中断，可重新准备该数据集的模型",
    }
    fail_job(db, job, "interrupted", message[job.kind])


def recover_abandoned_jobs(db_factory, *, training=False):
    cutoff = now() - INTERRUPTED_AFTER
    with db_factory() as db:
        candidates = db.scalars(
            select(Job.id)
            .where(
                Job.status == "running",
                Job.updated_at <= cutoff,
                Job.kind == "train" if training else Job.kind != "train",
                Job.payload["worker_id"].as_string().is_not(None),
            )
            .order_by(Job.updated_at, Job.id)
        ).all()
    recovered = 0
    for job_id in candidates:
        with db_factory() as db:
            job = db.scalar(select(Job).where(Job.id == job_id).with_for_update(skip_locked=True))
            if job is not None and job_expired(db, job, cutoff, require_worker=True):
                interrupt_job(db, job)
                db.commit()
                recovered += 1
                if recovered == 25:
                    break
    return recovered
