"""Event-day time and the HR-controlled Secret Santa reveal.

Revision ID: d2a6c8e0f4b1
Revises: c9f3a5b7d2e4
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d2a6c8e0f4b1"
down_revision: Union[str, Sequence[str], None] = "c9f3a5b7d2e4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.add_column(sa.Column("event_time", sa.String(40), nullable=True))
        b.add_column(sa.Column("santas_revealed_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("santas_revealed_by", sa.Integer(), nullable=True))
        b.create_foreign_key("fk_events_santas_revealed_by", "admin_users", ["santas_revealed_by"], ["id"])


def downgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.drop_constraint("fk_events_santas_revealed_by", type_="foreignkey")
        b.drop_column("santas_revealed_by")
        b.drop_column("santas_revealed_at")
        b.drop_column("event_time")
