"""Add the optional product catalog scoped to an imported dataset."""

from alembic import op
import sqlalchemy as sa

revision = "96a3f40df32a"
down_revision = "831430356b05"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "catalog_items",
        sa.Column("dataset_id", sa.String(32), sa.ForeignKey("datasets.id"), primary_key=True),
        sa.Column("item_id", sa.String(128), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("image_url", sa.String(500), nullable=False),
        sa.Column("available", sa.Boolean(), nullable=False),
    )


def downgrade():
    op.drop_table("catalog_items")
