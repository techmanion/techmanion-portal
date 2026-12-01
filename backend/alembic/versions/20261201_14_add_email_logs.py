"""Add an email log for outgoing emails such as salary slips.

Revision ID: 20261201_14
Revises: 20261030_13
"""

from alembic import op
import sqlalchemy as sa

revision = "20261201_14"
down_revision = "20261030_13"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "email_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.Enum("SALARY_SLIP", name="emailkind"), nullable=False),
        sa.Column("entity_type", sa.String(60), nullable=False),
        sa.Column("entity_id", sa.Integer(), nullable=False),
        sa.Column("recipient", sa.String(320), nullable=False),
        sa.Column("subject", sa.String(255), nullable=False),
        sa.Column("status", sa.Enum("SENT", "FAILED", name="emailstatus"), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("sent_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_email_logs_kind", "email_logs", ["kind"])
    op.create_index("ix_email_logs_entity_id", "email_logs", ["entity_id"])


def downgrade() -> None:
    op.drop_index("ix_email_logs_entity_id", table_name="email_logs")
    op.drop_index("ix_email_logs_kind", table_name="email_logs")
    op.drop_table("email_logs")
    sa.Enum(name="emailstatus").drop(op.get_bind(), checkfirst=True)
    sa.Enum(name="emailkind").drop(op.get_bind(), checkfirst=True)
