"""simple registration form: settings and entries

Revision ID: c3d5f7a9e1b2
Revises: a7c1e9d4b2f0

The earlier event/assignment tables are left in place untouched; the app no longer uses them.
"""

import sqlalchemy as sa
from alembic import op

revision = "c3d5f7a9e1b2"
down_revision = "a7c1e9d4b2f0"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "form_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("is_open", sa.Boolean(), nullable=False),
        sa.Column("closes_at", TS, nullable=True),
        sa.Column("event_date", sa.Date(), nullable=True),
        sa.Column("gift_budget", sa.String(100), nullable=True),
        sa.Column("venue", sa.String(200), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("departments", sa.Text(), nullable=True),
        sa.Column("email_domain", sa.String(100), nullable=True),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_table(
        "santa_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("employee_code", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("email", sa.String(254), nullable=False, unique=True),
        sa.Column("phone", sa.String(32), nullable=True),
        sa.Column("department", sa.String(120), nullable=False),
        sa.Column("designation", sa.String(120), nullable=True),
        sa.Column("gift_wish", sa.Text(), nullable=False),
        sa.Column("interests", sa.Text(), nullable=True),
        sa.Column("avoid", sa.Text(), nullable=True),
        sa.Column("gift_link", sa.String(1000), nullable=True),
        sa.Column("gift_image", sa.LargeBinary(), nullable=True),
        sa.Column("gift_image_type", sa.String(32), nullable=True),
        sa.Column("ip", sa.String(64), nullable=True),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_index("ix_santa_entries_created_at", "santa_entries", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_santa_entries_created_at", table_name="santa_entries")
    op.drop_table("santa_entries")
    op.drop_table("form_settings")
