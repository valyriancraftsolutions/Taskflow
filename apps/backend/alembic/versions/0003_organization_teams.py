"""Add tenant-scoped teams and team memberships.

Revision ID: 0003_organization_teams
Revises: 0002_project_task_collaboration
Create Date: 2026-12-26
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_organization_teams"
down_revision: Union[str, None] = "0002_project_task_collaboration"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "organization_teams",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("id", "organization_id", name="uq_team_id_org"),
        sa.UniqueConstraint("organization_id", "name", name="uq_team_org_name"),
    )
    op.create_index(
        "ix_organization_teams_organization_id",
        "organization_teams",
        ["organization_id"],
    )
    op.create_index(
        "ix_team_organization_name",
        "organization_teams",
        ["organization_id", "name"],
    )

    op.create_table(
        "organization_team_memberships",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("team_id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("added_by_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["added_by_id"], ["users.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "user_id"],
            ["organization_memberships.organization_id", "organization_memberships.user_id"],
            ondelete="CASCADE",
            name="fk_team_membership_org_member",
        ),
        sa.ForeignKeyConstraint(
            ["team_id", "organization_id"],
            ["organization_teams.id", "organization_teams.organization_id"],
            ondelete="CASCADE",
            name="fk_team_membership_team_org",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("team_id", "user_id", name="uq_team_membership_user"),
    )
    op.create_index(
        "ix_organization_team_memberships_team_id",
        "organization_team_memberships",
        ["team_id"],
    )
    op.create_index(
        "ix_organization_team_memberships_organization_id",
        "organization_team_memberships",
        ["organization_id"],
    )
    op.create_index(
        "ix_organization_team_memberships_user_id",
        "organization_team_memberships",
        ["user_id"],
    )
    op.create_index(
        "ix_team_membership_user_team",
        "organization_team_memberships",
        ["user_id", "team_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_team_membership_user_team",
        table_name="organization_team_memberships",
    )
    op.drop_index(
        "ix_organization_team_memberships_user_id",
        table_name="organization_team_memberships",
    )
    op.drop_index(
        "ix_organization_team_memberships_organization_id",
        table_name="organization_team_memberships",
    )
    op.drop_index(
        "ix_organization_team_memberships_team_id",
        table_name="organization_team_memberships",
    )
    op.drop_table("organization_team_memberships")
    op.drop_index("ix_team_organization_name", table_name="organization_teams")
    op.drop_index(
        "ix_organization_teams_organization_id",
        table_name="organization_teams",
    )
    op.drop_table("organization_teams")
