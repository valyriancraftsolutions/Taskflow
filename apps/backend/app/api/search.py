from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.dashboard import accessible_project_ids
from app.db.models import (
    OrganizationMembership,
    Project,
    ProjectMembership,
    Task,
    User,
)
from app.db.session import get_db

router = APIRouter(tags=["search"])


@router.get("/search")
def global_search(
    q: str = Query(min_length=2, max_length=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    limit: int = Query(default=10, ge=1, le=25),
) -> dict[str, list[dict[str, str | None]]]:
    term = f"%{q.strip()}%"
    project_ids = accessible_project_ids(user, db)
    projects = db.scalars(
        select(Project)
        .where(
            Project.id.in_(project_ids),
            or_(Project.name.ilike(term), Project.identifier.ilike(term)),
        )
        .order_by(Project.updated_at.desc())
        .limit(limit)
    ).all() if project_ids else []
    tasks = db.scalars(
        select(Task)
        .where(
            Task.project_id.in_(project_ids),
            or_(Task.title.ilike(term), Task.identifier.ilike(term)),
        )
        .order_by(Task.updated_at.desc())
        .limit(limit)
    ).all() if project_ids else []

    organization_ids = select(OrganizationMembership.organization_id).where(
        OrganizationMembership.user_id == user.id
    )
    members = db.scalars(
        select(User)
        .join(OrganizationMembership, OrganizationMembership.user_id == User.id)
        .where(
            OrganizationMembership.organization_id.in_(organization_ids),
            User.id != user.id,
            or_(User.display_name.ilike(term), User.email.ilike(term)),
        )
        .distinct()
        .order_by(User.display_name)
        .limit(limit)
    ).all()

    return {
        "projects": [
            {
                "id": str(project.id),
                "name": project.name,
                "identifier": project.identifier,
                "status": project.status,
            }
            for project in projects
        ],
        "tasks": [
            {
                "id": str(task.id),
                "title": task.title,
                "identifier": task.identifier,
                "status": task.status,
                "project_id": str(task.project_id),
            }
            for task in tasks
        ],
        "members": [
            {
                "id": str(member.id),
                "display_name": member.display_name,
                "email": member.email,
            }
            for member in members
        ],
    }
