"""Wishlist links, the anonymous Santa chat and the exchange-day wall.

Revision ID: f6c9e1a3b5d7
Revises: e4b8d0f2a6c3
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f6c9e1a3b5d7"
down_revision: Union[str, Sequence[str], None] = "e4b8d0f2a6c3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("registrations") as b:
        b.add_column(sa.Column("wishlist_links", sa.JSON(), nullable=True))
    with op.batch_alter_table("events") as b:
        b.add_column(sa.Column("chat_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "chat_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id", ondelete="CASCADE"), nullable=False),
        sa.Column("santa_employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("recipient_employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sender_role", sa.String(10), nullable=False),
        sa.Column("body", sa.String(500), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hidden_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hidden_by", sa.Integer(), sa.ForeignKey("admin_users.id"), nullable=True),
        sa.CheckConstraint("sender_role in ('santa', 'recipient')", name="ck_chat_sender_role"),
    )
    op.create_index("ix_chat_messages_event_id", "chat_messages", ["event_id"])
    op.create_index("ix_chat_messages_pair", "chat_messages", ["event_id", "santa_employee_id", "recipient_employee_id"])
    op.create_table(
        "wall_notes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id", ondelete="CASCADE"), nullable=False),
        sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("body", sa.String(280), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("hidden_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hidden_by", sa.Integer(), sa.ForeignKey("admin_users.id"), nullable=True),
    )
    op.create_index("ix_wall_notes_event_id", "wall_notes", ["event_id"])


def downgrade() -> None:
    op.drop_index("ix_wall_notes_event_id", table_name="wall_notes")
    op.drop_table("wall_notes")
    op.drop_index("ix_chat_messages_pair", table_name="chat_messages")
    op.drop_index("ix_chat_messages_event_id", table_name="chat_messages")
    op.drop_table("chat_messages")
    with op.batch_alter_table("events") as b:
        b.drop_column("chat_enabled")
    with op.batch_alter_table("registrations") as b:
        b.drop_column("wishlist_links")
