"""Release 1: employee journey, gift register, readiness checklist, announcements.

Revision ID: c9f3a5b7d2e4
Revises: b8e2d4f6a1c3
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c9f3a5b7d2e4"
down_revision: Union[str, Sequence[str], None] = "b8e2d4f6a1c3"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    with op.batch_alter_table("employees") as b:
        b.add_column(sa.Column("email_source", sa.String(16), nullable=False, server_default="master"))
    with op.batch_alter_table("registrations") as b:
        b.add_column(sa.Column("rules_accepted_at", TS, nullable=True))
        b.add_column(sa.Column("gift_ready_at", TS, nullable=True))
        b.add_column(sa.Column("gift_dropped_at", TS, nullable=True))
    op.create_table(
        "event_tasks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("category", sa.String(60)),
        sa.Column("owner", sa.String(120)),
        sa.Column("due_date", sa.Date()),
        sa.Column("status", sa.String(16), nullable=False, server_default="todo"),
        sa.Column("notes", sa.Text()),
        sa.Column("sort", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_table(
        "announcements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.Text()),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("admin_users.id")),
        sa.Column("created_at", TS, nullable=False),
    )


def downgrade() -> None:
    op.drop_table("announcements")
    op.drop_table("event_tasks")
    with op.batch_alter_table("registrations") as b:
        b.drop_column("gift_dropped_at")
        b.drop_column("gift_ready_at")
        b.drop_column("rules_accepted_at")
    with op.batch_alter_table("employees") as b:
        b.drop_column("email_source")
