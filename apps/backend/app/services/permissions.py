from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    OrganizationMembership,
    OrganizationRole,
    Project,
    ProjectMembership,
    Task,
    User,
)


def project_access(
    project_id: UUID,
    user: User,
    db: Session,
) -> tuple[Project, OrganizationMembership, ProjectMembership | None]:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    organization_membership = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == project.organization_id,
            OrganizationMembership.user_id == user.id,
        )
    )
    if organization_membership is None:
        raise HTTPException(status_code=404, detail="Project not found")
    project_membership = db.scalar(
        select(ProjectMembership).where(
            ProjectMembership.project_id == project.id,
            ProjectMembership.user_id == user.id,
        )
    )
    if organization_membership.role not in {
        OrganizationRole.OWNER.value,
        OrganizationRole.ADMIN.value,
    } and project_membership is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project, organization_membership, project_membership


def task_access(
    task_id: UUID,
    user: User,
    db: Session,
) -> tuple[Task, Project, OrganizationMembership, ProjectMembership | None]:
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    project, organization_membership, project_membership = project_access(
        task.project_id, user, db
    )
    return task, project, organization_membership, project_membership


def require_project_manager(
    membership: OrganizationMembership,
    project_membership: ProjectMembership | None,
) -> None:
    if membership.role in {OrganizationRole.OWNER.value, OrganizationRole.ADMIN.value}:
        return
    if (
        membership.role == OrganizationRole.PROJECT_MANAGER.value
        and project_membership is not None
    ):
        return
    raise HTTPException(status_code=403, detail="Project manager permission required")


def require_task_editor(
    membership: OrganizationMembership,
    project_membership: ProjectMembership | None,
    task: Task | None = None,
    user: User | None = None,
    changes: set[str] | None = None,
) -> None:
    role = membership.role
    if role in {OrganizationRole.OWNER.value, OrganizationRole.ADMIN.value}:
        return
    if role == OrganizationRole.PROJECT_MANAGER.value and project_membership is not None:
        return
    if role == OrganizationRole.MEMBER.value and project_membership is not None:
        if task is None:
            return
        if task.assigned_user_id == user.id and (changes or set()) <= {"status"}:
            return
    raise HTTPException(status_code=403, detail="Task edit permission required")
