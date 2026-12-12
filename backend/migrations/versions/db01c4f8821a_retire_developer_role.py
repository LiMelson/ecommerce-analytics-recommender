"""Retire the developer role and revoke its active sessions."""

import sqlalchemy as sa
from alembic import op

revision = "db01c4f8821a"
down_revision = "b66d2cafe612"
branch_labels = None
depends_on = None


def upgrade():
    accounts = sa.table("accounts", sa.column("username"), sa.column("role_id"), sa.column("enabled"))
    sessions = sa.table("login_sessions", sa.column("account_id"))
    roles = sa.table("roles", sa.column("id"))
    developer_role = accounts.c.role_id == "developer"
    op.execute(sessions.delete().where(sessions.c.account_id.in_(sa.select(accounts.c.username).where(developer_role))))

    # Keep accounts referenced by business records so their ownership stays intact.
    references = (
        ("datasets", "created_by"),
        ("jobs", "created_by"),
        ("messages", "author_id"),
        ("model_versions", "created_by"),
        ("recommendation_runs", "created_by"),
    )
    unreferenced = []
    for name, column in references:
        table = sa.table(name, sa.column(column))
        unreferenced.append(~sa.exists(sa.select(1).select_from(table).where(table.c[column] == accounts.c.username)))
    op.execute(accounts.delete().where(developer_role, accounts.c.username == "developer", *unreferenced))
    op.execute(accounts.update().where(developer_role).values(role_id="viewer", enabled=False))
    op.execute(roles.delete().where(roles.c.id == "developer"))


def downgrade():
    # Account and session removal is irreversible. The old bootstrap seeds its roles.
    pass
