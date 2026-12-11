"""Keep dataset-scoped recommendation results and manual review."""

import sqlalchemy as sa
from alembic import op

revision = "b66d2cafe612"
down_revision = "96a3f40df32a"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "recommendation_runs",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("dataset_id", sa.String(32), sa.ForeignKey("datasets.id"), nullable=False),
        sa.Column("created_by", sa.String(30), sa.ForeignKey("accounts.username"), nullable=False),
        sa.Column("user_id", sa.String(128), nullable=False),
        sa.Column("model_version", sa.String(64), nullable=False),
        sa.Column("items", sa.JSON(), nullable=False),
        sa.Column("feedback", sa.String(16), nullable=True),
        sa.Column("reviewed_at", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_recommendation_runs_dataset_created", "recommendation_runs", ["dataset_id", "created_at", "id"])


def downgrade():
    op.drop_table("recommendation_runs")
