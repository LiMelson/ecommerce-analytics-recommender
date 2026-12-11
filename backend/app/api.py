import logging
from datetime import date
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import ValidationError
from sqlalchemy import or_, select
from sqlalchemy.orm import joinedload

from . import responses as o
from . import schemas as s
from .catalog import apply_catalog, read_catalog, replace_catalog
from .common import active_dataset, dataset_json, job_json, owned_dataset, pagination, workspace_setting
from .db import get_db
from .importing import BEHAVIORS, ImportValidationError, import_job_source, inbox_directory, queue_import, safe_inbox
from .ingestion import import_reject_path, inspect_source, validate_source
from .job_recovery import INTERRUPTED_AFTER, can_retry_job, interrupt_job, job_expired, link_retry
from .models import AuditLog, Dataset, Job, Message, ModelVersion, RecommendationRun, audit, now
from .operations import operations_status
from .recommendation_history import run_csv, run_summary
from .security import principal, require
from .training import WEBSITE_MODEL_ID, deploy_model, deployed_model, enqueue_training, training_job
from .uploads import consume_upload, receive_upload, stage_upload, staged_upload

router = APIRouter(prefix="/api/v1")
logger = logging.getLogger(__name__)
Page = Query(1, ge=1, le=10000)
Size = Query(20, ge=1, le=100)
IMPORT_OPTION_KEYS = {"clean", "mapping", "skip_invalid", "max_bad_rows", "max_bad_ratio"}


def filters(keyword, behavior, from_day, to_day):
    if behavior and behavior not in BEHAVIORS:
        raise HTTPException(422, "行为类型无效")
    if from_day and to_day and from_day > to_day:
        raise HTTPException(422, "开始日期不能晚于结束日期")
    return {
        "keyword": keyword,
        "behavior": behavior,
        "from": from_day.isoformat() if from_day else "",
        "to": to_day.isoformat() if to_day else "",
    }


def can_manage_jobs(user):
    if not set(user["permissions"]) & {"数据导入", "任务管理"}:
        raise HTTPException(403, "当前账号没有任务访问权限")


def own_job(db, job_id, user, *, write=False):
    can_manage_jobs(user)
    job = db.get(Job, job_id, with_for_update=write)
    if not job or job.created_by != user["account"].username or not owned_dataset(db, job.created_by, job.dataset_id):
        raise HTTPException(404, "任务不存在")
    return job


@router.get("/datasets", tags=["数据集"], response_model=o.Page[o.Dataset])
def datasets(page: int = Page, page_size: int = Size, user=Depends(require("数据概览")), db=Depends(get_db)):
    owner = user["account"].username
    active = workspace_setting(db, owner, "active_dataset")
    return pagination(
        db,
        select(Dataset).where(Dataset.created_by == owner).order_by(Dataset.created_at.desc(), Dataset.id.desc()),
        page,
        page_size,
        lambda d: dataset_json(d, active.value if active else ""),
    )


@router.get("/datasets/active", tags=["数据集"], response_model=o.ActiveDataset)
def current_dataset(user=Depends(require("数据概览")), db=Depends(get_db)):
    owner = user["account"].username
    setting = workspace_setting(db, owner, "active_dataset")
    dataset = owned_dataset(db, owner, setting.value) if setting else None
    return {"dataset": dataset_json(dataset, dataset.id) if dataset else None}


@router.get("/datasets/template", tags=["数据集"])
def template(user=Depends(require("数据导入"))):
    return Response(
        "user_id,item_id,category_id,behavior_type,timestamp\r\nu001,p001,c001,pv,2026-11-01T08:00:00+08:00\r\n",
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="behavior-template.csv"'},
    )


@router.get("/datasets/inbox", tags=["数据集"])
def inbox_files(request: Request, user=Depends(principal)):
    can_manage_jobs(user)
    root = inbox_directory(request.app.state.settings, user["account"].username)
    root.mkdir(parents=True, exist_ok=True)
    items = []
    for path in root.iterdir():
        if path.is_file() and path.suffix.lower() in {".csv", ".parquet"} and path.resolve().parent == root:
            stat = path.stat()
            items.append({"relative_path": path.name, "bytes": stat.st_size, "modified_at": int(stat.st_mtime)})
    items.sort(key=lambda p: p["modified_at"], reverse=True)
    return {"items": items[:200], "limit": 200}


@router.post("/datasets/inspect", tags=["数据集"], response_model=o.ImportPreview)
def inspect_upload(request: Request, file: UploadFile = File(...), user=Depends(require("数据导入"))):
    try:
        return stage_upload(request.app.state.settings, user["account"].username, file, inspect_source)
    except ImportValidationError as exc:
        raise HTTPException(422, str(exc)) from None


@router.get("/datasets/inbox/inspect", tags=["数据集"], response_model=o.ImportPreview)
def inspect_inbox(request: Request, relative_path: str = Query(min_length=1, max_length=300), user=Depends(principal)):
    can_manage_jobs(user)
    try:
        path = safe_inbox(request.app.state.settings, relative_path, user["account"].username)
        with path.open("rb") as stream:
            return inspect_source(stream, path.suffix.lower())
    except (ImportValidationError, OSError):
        raise HTTPException(422, "无法预览该文件，请检查个人收件目录和文件格式") from None


@router.post("/datasets/import", status_code=202, tags=["数据集"], response_model=o.ImportResult)
def upload(
    request: Request,
    file: UploadFile = File(...),
    name: str = "",
    activate: bool = True,
    options: str = Form("{}", max_length=4096),
    user=Depends(require("数据导入")),
    db=Depends(get_db),
):
    settings = request.app.state.settings
    try:
        import_options = s.ImportOptions.model_validate_json(options).model_dump()
    except ValidationError:
        raise HTTPException(422, "导入设置无效，请检查字段映射") from None
    owner = user["account"].username
    root = inbox_directory(settings, owner) / ".uploads"
    path, filename = receive_upload(file, root, settings.upload_limit_mb)
    try:
        if import_options["clean"]:
            validate_source(path, settings.import_batch_size, import_options)
        dataset, job = queue_import(
            db, owner, path, name[:100] or filename[:100], activate, options=import_options, filename=filename
        )
    except ImportValidationError as exc:
        path.unlink(missing_ok=True)
        raise HTTPException(422, str(exc)) from None
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return {"dataset": dataset_json(dataset), "job": job_json(job)}


@router.post("/datasets/import-staged", status_code=202, tags=["数据集"], response_model=o.ImportResult)
def import_staged(body: s.StagedImport, request: Request, user=Depends(require("数据导入")), db=Depends(get_db)):
    settings = request.app.state.settings
    owner = user["account"].username
    options = body.model_dump(include=IMPORT_OPTION_KEYS)
    path, filename = staged_upload(settings, owner, body.upload_id)
    try:
        validate_source(path, settings.import_batch_size, options)
    except FileNotFoundError:
        raise HTTPException(409, "暂存文件已被使用或过期，请重新选择文件") from None
    except ImportValidationError as exc:
        raise HTTPException(422, str(exc)) from None
    with consume_upload(path) as source:
        dataset, job = queue_import(
            db, owner, source, body.name or filename[:100], body.activate, options=options, filename=filename
        )
    return {"dataset": dataset_json(dataset), "job": job_json(job)}


@router.post("/datasets/import-local", status_code=202, tags=["数据集"], response_model=o.ImportResult)
def import_local(body: s.FileImport, request: Request, user=Depends(principal), db=Depends(get_db)):
    can_manage_jobs(user)
    settings = request.app.state.settings
    owner = user["account"].username
    options = body.model_dump(include=IMPORT_OPTION_KEYS)
    try:
        path = safe_inbox(settings, body.relative_path, owner)
        if body.clean:
            validate_source(path, settings.import_batch_size, options)
    except ImportValidationError as exc:
        raise HTTPException(422, str(exc)) from None
    dataset, job = queue_import(db, owner, path, body.name, body.activate, options=options)
    return {"dataset": dataset_json(dataset), "job": job_json(job)}


@router.post("/datasets/{dataset_id}/activate", tags=["数据集"], response_model=o.Dataset)
def activate_dataset(dataset_id: str, user=Depends(require("数据概览")), db=Depends(get_db)):
    dataset = active_dataset(db, user["account"].username, dataset_id)
    setting = workspace_setting(db, user["account"].username, "active_dataset", write=True)
    setting.value = dataset.id
    audit(db, user["account"].username, "数据管理", "切换数据集", dataset.id)
    db.commit()
    return dataset_json(dataset, dataset.id)


@router.post("/datasets/{dataset_id}/catalog", tags=["数据集"], response_model=o.CatalogResult)
def import_catalog(
    dataset_id: str, file: UploadFile = File(...), user=Depends(require("数据导入")), db=Depends(get_db)
):
    owner = user["account"].username
    dataset = active_dataset(db, owner, dataset_id)
    if Path(file.filename or "").suffix.lower() != ".csv":
        raise HTTPException(422, "商品目录只接受 CSV 文件")
    try:
        items = read_catalog(file.file)
    except ImportValidationError as exc:
        raise HTTPException(422, str(exc)) from None
    db.get(Dataset, dataset.id, with_for_update=True)
    replace_catalog(db, dataset.id, items)
    audit(db, owner, "数据管理", "导入商品目录", f"数据集 {dataset.id}，商品 {len(items)} 件")
    db.commit()
    return {"items": len(items)}


@router.get("/overview", tags=["统计与画像"], response_model=o.Overview)
def overview(request: Request, dataset_id: str | None = None, user=Depends(require("数据概览")), db=Depends(get_db)):
    return request.app.state.analytics.overview(active_dataset(db, user["account"].username, dataset_id))


@router.get("/analytics/{metric}", tags=["统计与画像"], response_model=o.Metric)
def metric(
    metric: str, request: Request, dataset_id: str | None = None, user=Depends(require("行为分析")), db=Depends(get_db)
):
    if metric not in {"daily", "hourly", "heatmap", "funnel", "rf", "retention", "category", "product"}:
        raise HTTPException(404, "分析指标不存在")
    dataset = active_dataset(db, user["account"].username, dataset_id)
    return {"dataset_id": dataset.id, "items": request.app.state.analytics.metric(dataset, metric)}


@router.get("/users", tags=["统计与画像"], response_model=o.DatasetPage[o.UserSummary])
def users(
    request: Request,
    page: int = Page,
    page_size: int = Size,
    keyword: str = Query("", max_length=128),
    segment: str = Query("", max_length=40),
    dataset_id: str | None = None,
    user=Depends(require("行为分析")),
    db=Depends(get_db),
):
    return request.app.state.analytics.users(
        active_dataset(db, user["account"].username, dataset_id), page, page_size, keyword, segment
    )


@router.get("/users/profile", tags=["统计与画像"], response_model=o.UserProfile)
@router.get("/users/{user_id}/profile", tags=["统计与画像"], response_model=o.UserProfile)
def profile(
    user_id: str, request: Request, dataset_id: str | None = None, user=Depends(require("行为分析")), db=Depends(get_db)
):
    if len(user_id) > 128:
        raise HTTPException(422, "用户 ID 过长")
    result = request.app.state.analytics.profile(active_dataset(db, user["account"].username, dataset_id), user_id)
    if not result:
        raise HTTPException(404, "该用户在当前数据集没有行为记录")
    return result


@router.get("/recommendation-users", tags=["算法接入"], response_model=o.RecommendationUsers)
def recommendation_users(
    request: Request,
    dataset_id: str | None = None,
    keyword: str = Query("", max_length=128),
    user=Depends(require("推荐查看")),
    db=Depends(get_db),
):
    dataset = active_dataset(db, user["account"].username, dataset_id)
    return {"items": request.app.state.analytics.recommendation_users(dataset, keyword.strip())}


@router.get("/behaviors", tags=["行为明细"], response_model=o.DatasetPage[o.Behavior])
def behaviors(
    request: Request,
    page: int = Page,
    page_size: int = Size,
    keyword: str = Query("", max_length=128),
    behavior: str = "",
    from_day: date | None = None,
    to_day: date | None = None,
    dataset_id: str | None = None,
    user=Depends(require("行为分析")),
    db=Depends(get_db),
):
    f = filters(keyword, behavior, from_day, to_day)
    return request.app.state.analytics.behaviors(
        active_dataset(db, user["account"].username, dataset_id),
        page,
        page_size,
        f["keyword"],
        f["behavior"],
        f["from"],
        f["to"],
    )


@router.post("/behaviors/export", status_code=202, tags=["行为明细"], response_model=o.Job)
def export(
    keyword: str = Query("", max_length=128),
    behavior: str = "",
    from_day: date | None = None,
    to_day: date | None = None,
    dataset_id: str | None = None,
    user=Depends(require("数据导入")),
    db=Depends(get_db),
):
    payload = filters(keyword, behavior, from_day, to_day)
    dataset = active_dataset(db, user["account"].username, dataset_id)
    job = Job(kind="export", dataset_id=dataset.id, created_by=user["account"].username, payload=payload)
    db.add(job)
    audit(db, user["account"].username, "数据管理", "提交导出任务", dataset.id)
    db.commit()
    return job_json(job)


@router.get("/jobs", tags=["后台任务"], response_model=o.Page[o.Job])
def jobs(
    page: int = Page, page_size: int = Size, dataset_id: str | None = None, user=Depends(principal), db=Depends(get_db)
):
    can_manage_jobs(user)
    owner = user["account"].username
    query = (
        select(Job)
        .join(Dataset, Job.dataset_id == Dataset.id)
        .options(joinedload(Job.dataset))
        .where(Job.created_by == owner, Dataset.created_by == owner)
        .order_by(Job.created_at.desc(), Job.id.desc())
    )
    if dataset_id:
        query = query.where(Job.dataset_id == dataset_id)
    return pagination(db, query, page, page_size, job_json)


@router.get("/operations", tags=["运行状态"], response_model=o.Operations)
def operations(request: Request, user=Depends(require("任务管理")), db=Depends(get_db)):
    return operations_status(request.app.state, db, user["account"].username)


@router.get("/jobs/{job_id}", tags=["后台任务"], response_model=o.Job)
def job_status(job_id: str, user=Depends(principal), db=Depends(get_db)):
    return job_json(own_job(db, job_id, user))


@router.post("/jobs/{job_id}/recover", tags=["后台任务"], response_model=o.Job)
def recover_job(job_id: str, user=Depends(require("任务管理")), db=Depends(get_db)):
    job = own_job(db, job_id, user, write=True)
    if not job_expired(db, job, now() - INTERRUPTED_AFTER):
        raise HTTPException(409, "任务须连续十分钟无进展，且没有工作进程继续处理，才能结束")
    interrupt_job(db, job)
    db.commit()
    return job_json(job)


@router.post("/jobs/{job_id}/retry", status_code=202, tags=["后台任务"], response_model=o.Job)
def retry_job(job_id: str, request: Request, user=Depends(principal), db=Depends(get_db)):
    original = own_job(db, job_id, user, write=True)
    payload = original.payload
    if retry_id := payload.get("retry_job_id"):
        db.commit()
        return job_json(own_job(db, retry_id, user))
    if not can_retry_job(original):
        if original.kind == "import" and original.status == "failed":
            raise HTTPException(409, "请根据失败提示修正数据，再重新上传")
        raise HTTPException(409, "当前任务不支持从原条件重试")
    dataset = original.dataset
    if original.kind == "import":
        try:
            path = import_job_source(request.app.state.settings, original.created_by, payload)
        except ImportValidationError as exc:
            raise HTTPException(409, str(exc)) from None
        except OSError:
            raise HTTPException(409, "导入源文件暂时无法读取，请检查文件后重试或重新上传") from None
        _, job = queue_import(
            db,
            original.created_by,
            path,
            dataset.name,
            payload.get("activate", True),
            dataset.is_demo,
            options=payload.get("options"),
            filename=dataset.filename,
            retry_of=original,
        )
    else:
        job = Job(
            kind="export",
            dataset_id=dataset.id,
            created_by=original.created_by,
            payload={key: payload[key] for key in ("keyword", "behavior", "from", "to") if key in payload},
        )
        db.add(job)
        link_retry(db, original, job)
        audit(db, original.created_by, "数据管理", "重试导出任务", original.id)
        db.commit()
    return job_json(job)


@router.get("/jobs/{job_id}/download", tags=["后台任务"])
def download(job_id: str, request: Request, user=Depends(principal), db=Depends(get_db)):
    job = own_job(db, job_id, user)
    if job.kind != "export" or job.status != "ready":
        raise HTTPException(409, "导出文件尚未就绪")
    path = request.app.state.settings.instance_dir / "exports" / f"{job.id}.csv"
    if not path.is_file():
        raise HTTPException(404, "导出文件已清理，请重新导出")
    return FileResponse(path, filename="用户行为数据.csv", media_type="text/csv")


@router.get("/jobs/{job_id}/rejects", tags=["后台任务"], response_class=FileResponse)
def download_rejected_rows(job_id: str, request: Request, user=Depends(principal), db=Depends(get_db)):
    job = own_job(db, job_id, user)
    report = job.payload.get("import_report") or {}
    if job.kind != "import" or job.status not in ("ready", "failed") or not report.get("has_reject_file"):
        raise HTTPException(404, "该任务没有可下载的错误明细")
    path = import_reject_path(request.app.state.settings, job.id)
    if not path.is_file():
        raise HTTPException(404, "错误明细文件已清理")
    return FileResponse(path, filename=f"导入错误明细-{job.id[:8]}.csv", media_type="text/csv")


@router.get("/logs", tags=["日志与留言"], response_model=o.Page[o.Log])
def logs(
    page: int = Page,
    page_size: int = Size,
    module: str = Query("", max_length=40),
    user=Depends(principal),
    db=Depends(get_db),
):
    query = select(AuditLog).order_by(AuditLog.id.desc())
    if module:
        query = query.where(AuditLog.module == module)
    account_logs = AuditLog.module == "系统管理"
    own_logs = AuditLog.actor == user["account"].username
    query = query.where(or_(own_logs, account_logs) if "账号管理" in user["permissions"] else own_logs)
    return pagination(
        db,
        query,
        page,
        page_size,
        lambda log: {
            "id": log.id,
            "actor": log.actor,
            "module": log.module,
            "action": log.action,
            "detail": log.detail,
            "status": log.status,
            "created_at": log.created_at,
        },
    )


@router.get("/messages", tags=["日志与留言"], response_model=o.Page[o.Message])
def messages(page: int = Page, page_size: int = Size, user=Depends(principal), db=Depends(get_db)):
    return pagination(db, select(Message).order_by(Message.id.desc()), page, page_size, message_json)


def message_json(message):
    return {
        "id": message.id,
        "author_id": message.author_id,
        "name": message.author_name,
        "type": message.type,
        "content": message.content,
        "done": message.done,
        "created_at": message.created_at,
    }


@router.post("/messages", status_code=201, tags=["日志与留言"], response_model=o.Message)
def post_message(body: s.MessageCreate, user=Depends(principal), db=Depends(get_db)):
    message = Message(author_id=user["account"].username, author_name=user["account"].name, **body.model_dump())
    db.add(message)
    audit(db, user["account"].username, "系统", "发布留言")
    db.commit()
    return message_json(message)


@router.patch("/messages/{message_id}", tags=["日志与留言"], response_model=o.Message)
def mark_message(message_id: int, body: s.MessageUpdate, user=Depends(principal), db=Depends(get_db)):
    message = db.get(Message, message_id)
    if not message:
        raise HTTPException(404, "留言不存在")
    if message.author_id != user["account"].username and "账号管理" not in user["permissions"]:
        raise HTTPException(403, "只能处理自己发布的留言")
    message.done = body.done
    audit(db, user["account"].username, "系统", "修改留言状态", message.id)
    db.commit()
    return message_json(message)


@router.get("/models/active", tags=["算法接入"], response_model=o.ActiveModel)
def active_model(dataset_id: str | None = None, user=Depends(require("推荐查看")), db=Depends(get_db)):
    owner = user["account"].username
    if dataset_id is None:
        current = workspace_setting(db, owner, "active_dataset")
        if not current or not owned_dataset(db, owner, current.value):
            return {"status": "not_connected", "model": None}
        dataset_id = current.value
    dataset = active_dataset(db, owner, dataset_id)
    model = deployed_model(db, dataset)
    job = training_job(db, dataset.id)
    if model:
        return {"status": "registered", "model": model_json(model), "training_job": job_json(job) if job else None}
    status = job.status if job and job.status in ("queued", "running", "failed") else "training_required"
    return {"status": status, "model": None, "training_job": job_json(job) if job else None}


@router.post("/datasets/{dataset_id}/train", status_code=202, tags=["算法接入"], response_model=o.Job)
def prepare_model(dataset_id: str, candidate: bool = False, user=Depends(principal), db=Depends(get_db)):
    can_manage_jobs(user)
    dataset = active_dataset(db, user["account"].username, dataset_id)
    dataset = db.get(Dataset, dataset.id, with_for_update=True)
    if deployed_model(db, dataset, lock=True) and not candidate:
        raise HTTPException(409, "此数据集已有可用模型")
    job = training_job(db, dataset.id, lock=True)
    if not job or job.status not in ("queued", "running"):
        job = enqueue_training(db, dataset)
    db.commit()
    return job_json(job)


@router.get("/datasets/{dataset_id}/models", tags=["算法接入"], response_model=o.ModelVersions)
def dataset_models(
    dataset_id: str,
    page: int = Page,
    page_size: int = Size,
    user=Depends(require("推荐查看")),
    db=Depends(get_db),
):
    dataset = active_dataset(db, user["account"].username, dataset_id)
    query = (
        select(ModelVersion)
        .where(ModelVersion.dataset_id == dataset.id)
        .order_by(ModelVersion.created_at.desc(), ModelVersion.id.desc())
    )
    active = deployed_model(db, dataset)
    return {
        **pagination(db, query, page, page_size, model_json),
        "active_model_id": active.id if active else None,
    }


def model_json(model):
    return {
        "id": model.id,
        "dataset_id": model.dataset_id,
        "name": model.name,
        "metrics": model.metrics,
        "note": model.note,
        "created_at": model.created_at,
    }


@router.post("/models", status_code=201, tags=["算法接入"], response_model=o.Model)
def register_model(body: s.ModelCreate, user=Depends(require("任务管理")), db=Depends(get_db)):
    from sqlalchemy.exc import IntegrityError

    active_dataset(db, user["account"].username, body.dataset_id)
    if WEBSITE_MODEL_ID.fullmatch(body.id):
        raise HTTPException(422, "该模型版本格式由后台训练使用")
    model = ModelVersion(**body.model_dump(), created_by=user["account"].username)
    db.add(model)
    audit(db, user["account"].username, "智能推荐", "登记模型版本", body.id)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "模型版本已存在") from None
    return model_json(model)


@router.post("/models/{model_id}/activate", tags=["算法接入"], response_model=o.Model)
def activate_model(model_id: str, request: Request, user=Depends(principal), db=Depends(get_db)):
    can_manage_jobs(user)
    model = db.get(ModelVersion, model_id)
    if not model or not owned_dataset(db, user["account"].username, model.dataset_id):
        raise HTTPException(404, "模型不存在")
    dataset = active_dataset(db, user["account"].username)
    if dataset.id != model.dataset_id:
        raise HTTPException(409, "模型训练数据版本与当前数据集不一致")
    dataset = db.get(Dataset, dataset.id, with_for_update=True)
    if WEBSITE_MODEL_ID.fullmatch(model.id):
        asset = request.app.state.settings.instance_dir / "recommendation" / dataset.id / model.id
        if not (asset / "registry.json").is_file() or not (asset / "model.asset").is_file():
            raise HTTPException(409, "模型产物不可用，请选择其他版本或重新训练")
    deploy_model(db, dataset, model.id)
    audit(db, user["account"].username, "智能推荐", "启用模型版本", model.id)
    db.commit()
    return model_json(model)


@router.get("/recommendations", response_model=s.RecommendationRunResult, tags=["算法接入"])
def recommendations(
    request: Request,
    user_id: str = Query(min_length=1, max_length=128),
    dataset_id: str | None = None,
    user=Depends(require("推荐查看")),
    db=Depends(get_db),
):
    user_id = user_id.strip()
    if not user_id or any(ord(char) < 32 for char in user_id):
        raise HTTPException(422, "用户 ID 不能为空或包含控制字符")
    owner = user["account"].username
    dataset = active_dataset(db, owner, dataset_id)
    model = deployed_model(db, dataset)
    url = request.app.state.settings.recommender_url
    if not model:
        raise HTTPException(503, "当前数据集的模型尚未就绪，请查看训练状态")
    if not url:
        raise HTTPException(503, "推荐服务地址尚未配置")
    report = (dataset.summary or {}).get("import_report", {})
    provider_dataset_id = dataset.id
    website_model = WEBSITE_MODEL_ID.fullmatch(model.id) is not None
    if not website_model and report.get("canonical", True) and not report.get("rejected"):
        provider_dataset_id = request.app.state.settings.recommender_dataset_bindings.get(dataset.sha256, dataset.id)
    payload = {"user_id": user_id, "dataset_id": provider_dataset_id, "model_version": model.id, "limit": 10}
    try:
        with httpx.stream(
            "POST", url, json=payload, timeout=30 if website_model else 5, follow_redirects=False
        ) as response:
            response.raise_for_status()
            chunks, size = [], 0
            for chunk in response.iter_bytes():
                size += len(chunk)
                if size > 1024 * 1024:
                    raise ValueError("provider response too large")
                chunks.append(chunk)
            result = s.RecommendationResult.model_validate_json(b"".join(chunks))
        if (result.user_id, result.dataset_id, result.model_version) != (user_id, provider_dataset_id, model.id):
            raise ValueError("provider version mismatch")
        if [i.rank for i in result.items] != list(range(1, len(result.items) + 1)) or len(
            {i.item_id for i in result.items}
        ) != len(result.items):
            raise ValueError("provider ordering or uniqueness mismatch")
    except Exception:
        logger.exception("Recommendation provider failed")
        raise HTTPException(502, "算法服务不可用或返回格式不符合接入约定") from None
    items = apply_catalog(db, dataset.id, result.items)
    run = RecommendationRun(
        dataset_id=dataset.id,
        created_by=owner,
        user_id=user_id,
        model_version=model.id,
        items=[item.model_dump(mode="json") for item in items],
    )
    db.add(run)
    audit(db, owner, "智能推荐", "查询推荐", f"模型 {model.id}；用户 {user_id}")
    db.commit()
    return {**result.model_dump(exclude={"items"}), "dataset_id": dataset.id, "items": items, "run_id": run.id}


def owned_run(db, owner, run_id, *, write=False):
    run = db.get(RecommendationRun, run_id, with_for_update=write)
    if not run or run.created_by != owner or not owned_dataset(db, owner, run.dataset_id):
        raise HTTPException(404, "推荐记录不存在")
    return run


@router.get("/recommendations/history", response_model=o.Page[o.RecommendationRunSummary], tags=["算法接入"])
def recommendation_history(
    dataset_id: str | None = None,
    page: int = Page,
    page_size: int = Size,
    user=Depends(require("推荐查看")),
    db=Depends(get_db),
):
    owner = user["account"].username
    dataset = active_dataset(db, owner, dataset_id)
    query = (
        select(RecommendationRun)
        .where(RecommendationRun.dataset_id == dataset.id, RecommendationRun.created_by == owner)
        .order_by(RecommendationRun.created_at.desc(), RecommendationRun.id.desc())
    )
    return pagination(db, query, page, page_size, run_summary)


@router.get("/recommendations/history/{run_id}", response_model=o.RecommendationRunDetail, tags=["算法接入"])
def recommendation_detail(run_id: str, user=Depends(require("推荐查看")), db=Depends(get_db)):
    run = owned_run(db, user["account"].username, run_id)
    return {**run_summary(run), "items": run.items}


@router.patch("/recommendations/history/{run_id}", response_model=o.RecommendationRunSummary, tags=["算法接入"])
def review_recommendation(
    run_id: str, body: s.RecommendationReview, user=Depends(require("推荐查看")), db=Depends(get_db)
):
    owner = user["account"].username
    run = owned_run(db, owner, run_id, write=True)
    if run.feedback != body.feedback:
        run.feedback = body.feedback
        run.reviewed_at = now() if body.feedback else None
        audit(db, owner, "智能推荐", "更新人工复核", f"推荐记录 {run.id}")
        db.commit()
    return run_summary(run)


@router.get(
    "/recommendations/history/{run_id}/export",
    tags=["算法接入"],
    response_class=Response,
    responses={200: {"content": {"text/csv": {"schema": {"type": "string"}}}}},
)
def export_recommendation(run_id: str, user=Depends(require("推荐查看")), db=Depends(get_db)):
    run = owned_run(db, user["account"].username, run_id)
    return Response(
        run_csv(run),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="recommendations-{run.id[:12]}.csv"'},
    )
