"""HR "do not pair" rules.

Revision ID: e4b8d0f2a6c3
Revises: d2a6c8e0f4b1
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e4b8d0f2a6c3"
down_revision: Union[str, Sequence[str], None] = "d2a6c8e0f4b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pair_exclusions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id", ondelete="CASCADE"), nullable=False),
        sa.Column("employee_low_id", sa.Integer(), sa.ForeignKey("employees.id"), nullable=False),
        sa.Column("employee_high_id", sa.Integer(), sa.ForeignKey("employees.id"), nullable=False),
        sa.Column("reason", sa.String(200), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("admin_users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("event_id", "employee_low_id", "employee_high_id", name="uq_pair_exclusion"),
        sa.CheckConstraint("employee_low_id < employee_high_id", name="ck_pair_exclusion_order"),
    )
    op.create_index("ix_pair_exclusions_event_id", "pair_exclusions", ["event_id"])


def downgrade() -> None:
    op.drop_index("ix_pair_exclusions_event_id", table_name="pair_exclusions")
    op.drop_table("pair_exclusions")
