"""gift image on registrations

Revision ID: a7c1e9d4b2f0
Revises: fe11c238d5fe
"""

import sqlalchemy as sa
from alembic import op

revision = "a7c1e9d4b2f0"
down_revision = "fe11c238d5fe"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("registrations") as b:
        b.add_column(sa.Column("gift_image", sa.LargeBinary(), nullable=True))
        b.add_column(sa.Column("gift_image_type", sa.String(length=32), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("registrations") as b:
        b.drop_column("gift_image_type")
        b.drop_column("gift_image")
