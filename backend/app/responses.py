"""Public response contracts used by OpenAPI and runtime response validation."""

from datetime import date
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from .schemas import CatalogRecommendationItem


class Output(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


T = TypeVar("T")


class Page(Output, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class DatasetPage(Page[T], Generic[T]):
    dataset_id: str


class Account(Output):
    id: str
    name: str
    role_id: str
    role: str
    enabled: bool
    email: str
    team: str
    note: str
    created_at: int


class Session(Output):
    account: Account
    permissions: list[str]
    csrf_token: str


class Role(Output):
    id: str
    name: str
    permissions: list[str]


class Roles(Output):
    permissions: list[str]
    items: list[Role]


class Dataset(Output):
    id: str
    name: str
    filename: str
    source: str
    is_demo: bool
    status: Literal["queued", "importing", "ready", "failed"]
    row_count: int
    start_ms: int | None
    end_ms: int | None
    sha256: str
    summary: dict[str, Any]
    active: bool
    created_at: int


class ActiveDataset(Output):
    dataset: Dataset | None


class CatalogResult(Output):
    items: int


class ImportPreview(Output):
    columns: list[str]
    mapping: dict[str, str]
    sample: list[dict[str, str]]
    upload_id: str | None = None


class ImportReport(Output):
    read: int
    written: int
    rejected: int
    examples: list[str]
    mapping: dict[str, str]
    canonical: bool
    reason_counts: dict[str, int] = Field(default_factory=dict)
    rejected_ratio: float = 0.0
    scan_complete: bool | None = None
    has_reject_file: bool = False
    max_bad_rows: int = 0
    max_bad_ratio: float = 0.0


class Job(Output):
    id: str
    kind: Literal["import", "export", "train"]
    status: Literal["queued", "running", "ready", "failed"]
    dataset_id: str
    dataset_name: str
    dataset_status: str
    stage: str
    started_at: int | None = None
    related_job_id: str | None = None
    total_rows: int | None = None
    processed_rows: int
    error: str
    failure_code: Literal["interrupted", "operational", "source_invalid", "validation"] | None = None
    can_retry: bool = False
    retry_job_id: str | None = None
    retry_of: str | None = None
    import_report: ImportReport | None = None
    created_at: int
    updated_at: int


class ImportResult(Output):
    dataset: Dataset
    job: Job


class OperationsQueue(Output):
    queued: int
    running: int
    ready: int
    failed: int
    oldest_seconds: int | None


class RecommendationMetrics(Output):
    requests: int
    errors: int
    p95_ms: float | None
    window_seconds: int


class RecommendationRunSummary(Output):
    id: str
    dataset_id: str
    user_id: str
    model_version: str
    created_at: int
    item_count: int
    feedback: Literal["helpful", "unhelpful"] | None
    reviewed_at: int | None


class RecommendationRunDetail(RecommendationRunSummary):
    items: list[CatalogRecommendationItem]


class Operations(Output):
    services: dict[str, Literal["ready", "offline", "error", "unconfigured"]]
    queue: OperationsQueue
    recommendations: RecommendationMetrics


class RecommendationUser(Output):
    id: str
    interactions: int


class RecommendationUsers(Output):
    items: list[RecommendationUser]


class Counts(Output):
    pv: int
    fav: int
    cart: int
    buy: int


class Daily(Counts):
    day: date
    users: int


class Overview(Output):
    dataset_id: str
    counts: Counts
    total: int
    users: int
    items: int
    categories: int
    days: list[Daily]


class Metric(Output):
    dataset_id: str
    items: list[dict[str, Any]]


class Behavior(Output):
    id: int
    user: str
    item: str
    category: str
    type: Literal["pv", "fav", "cart", "buy"]
    t: int


class UserSummary(Output):
    user: str
    total: int
    itemCount: int
    counts: Counts
    last: int
    recency: int | None
    frequency: int
    segment: str


class UserProfile(UserSummary):
    dataset_id: str
    cats: list[tuple[str, int]]
    rows: list[Behavior]


class Log(Output):
    id: int
    actor: str
    module: str
    action: str
    detail: str
    status: str
    created_at: int


class Message(Output):
    id: int
    author_id: str
    name: str
    type: str
    content: str
    done: bool
    created_at: int


class Model(Output):
    id: str
    dataset_id: str
    name: str
    metrics: dict[str, float]
    note: str
    created_at: int


class ModelVersions(Page[Model]):
    active_model_id: str | None


class ActiveModel(Output):
    status: Literal["not_connected", "training_required", "queued", "running", "failed", "registered"]
    model: Model | None
    training_job: Job | None = None


class Ok(Output):
    ok: bool


class ErrorDetail(Output):
    field: str
    message: str


class ErrorBody(Output):
    code: int
    message: str
    details: list[ErrorDetail] | None = None


class ErrorReply(Output):
    error: ErrorBody
    request_id: str
