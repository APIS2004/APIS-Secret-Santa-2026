"""Draw separation of duties: who generated the draw, and whether a second admin must approve it.

Revision ID: b8e2d4f6a1c3
Revises: a7c1e9d4b2f0
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b8e2d4f6a1c3"
down_revision: Union[str, Sequence[str], None] = "a7c1e9d4b2f0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("events") as batch:
        batch.add_column(sa.Column("require_separate_approver", sa.Boolean(), nullable=False, server_default=sa.true()))
        batch.add_column(sa.Column("assignments_generated_by", sa.Integer(), nullable=True))
        batch.create_foreign_key("fk_events_generated_by", "admin_users", ["assignments_generated_by"], ["id"])


def downgrade() -> None:
    with op.batch_alter_table("events") as batch:
        batch.drop_constraint("fk_events_generated_by", type_="foreignkey")
        batch.drop_column("assignments_generated_by")
        batch.drop_column("require_separate_approver")
