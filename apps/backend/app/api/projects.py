from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import (
    current_membership,
    get_current_user,
    require_csrf,
    require_org_roles,
)
from app.db.models import (
    ActivityLog,
    OrganizationMembership,
    OrganizationRole,
    Project,
    ProjectMembership,
    ProjectStatus,
    Task,
    TaskStatus,
    User,
)
from app.db.session import get_db
from app.schemas.projects import ProjectCreateRequest, ProjectMemberCreateRequest, ProjectUpdateRequest
from app.services.activity import record_activity
from app.services.permissions import project_access, require_project_manager

router = APIRouter(tags=["projects"])


def project_summary(project: Project, db: Session) -> dict[str, object]:
    task_count, done_count = db.execute(
        select(
            func.count(Task.id),
            func.count(Task.id).filter(Task.status == TaskStatus.DONE.value),
        ).where(Task.project_id == project.id)
    ).one()
    return {
        "id": str(project.id),
        "organization_id": str(project.organization_id),
        "name": project.name,
        "description": project.description,
        "identifier": project.identifier,
        "owner_user_id": str(project.owner_user_id),
        "owner_name": project.owner.display_name,
        "start_date": project.start_date,
        "due_date": project.due_date,
        "priority": project.priority,
        "status": project.status,
        "task_count": task_count,
        "completed_task_count": done_count,
        "progress": round(done_count * 100 / task_count) if task_count else 0,
        "created_at": project.created_at,
        "updated_at": project.updated_at,
    }


def generated_identifier(name: str) -> str:
    words = [part for part in name.upper().replace("-", " ").split() if part]
    if len(words) == 1:
        return words[0][:6]
    return "".join(word[0] for word in words)[:8]


@router.post(
    "/organizations/{organization_id}/projects",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_project(
    organization_id: UUID,
    payload: ProjectCreateRequest,
    membership: OrganizationMembership = Depends(
        require_org_roles(
            OrganizationRole.OWNER,
            OrganizationRole.ADMIN,
            OrganizationRole.PROJECT_MANAGER,
        )
    ),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    identifier = payload.identifier or generated_identifier(payload.name)
    project = Project(
        organization_id=organization_id,
        name=payload.name,
        description=payload.description,
        identifier=identifier,
        owner_user_id=user.id,
        start_date=payload.start_date,
        due_date=payload.due_date,
        priority=payload.priority.value,
        status=payload.status.value,
    )
    db.add(project)
    db.flush()
    db.add(
        ProjectMembership(
            project_id=project.id,
            user_id=user.id,
            added_by_id=user.id,
        )
    )
    record_activity(
        db,
        organization_id=organization_id,
        actor_id=user.id,
        entity_type="project",
        entity_id=project.id,
        action="project.created",
        details={"name": project.name, "identifier": identifier},
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Project identifier is already in use") from None
    db.refresh(project)
    return project_summary(project, db)


@router.get("/organizations/{organization_id}/projects")
def list_projects(
    organization_id: UUID,
    membership: OrganizationMembership = Depends(current_membership),
    db: Session = Depends(get_db),
    search: str | None = Query(default=None, max_length=100),
    status_filter: ProjectStatus | None = Query(default=None, alias="status"),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> dict[str, object]:
    statement = select(Project).where(Project.organization_id == organization_id)
    if membership.role not in {OrganizationRole.OWNER.value, OrganizationRole.ADMIN.value}:
        statement = statement.join(
            ProjectMembership,
            ProjectMembership.project_id == Project.id,
        ).where(ProjectMembership.user_id == membership.user_id)
    if status_filter is not None:
        statement = statement.where(Project.status == status_filter.value)
    if search:
        pattern = f"%{search.strip()}%"
        statement = statement.where(
            or_(Project.name.ilike(pattern), Project.identifier.ilike(pattern))
        )
    count = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    projects = db.scalars(
        statement.order_by(Project.updated_at.desc()).offset(offset).limit(limit)
    ).all()
    return {
        "items": [project_summary(project, db) for project in projects],
        "total": count,
        "offset": offset,
        "limit": limit,
    }


@router.get("/projects/{project_id}")
def get_project(
    project_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    project, _, _ = project_access(project_id, user, db)
    return project_summary(project, db)


@router.patch(
    "/projects/{project_id}",
    dependencies=[Depends(require_csrf)],
)
def update_project(
    project_id: UUID,
    payload: ProjectUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    project, membership, project_membership = project_access(project_id, user, db)
    require_project_manager(membership, project_membership)
    changes = payload.model_dump(exclude_unset=True)
    for key, value in changes.items():
        if key in {"priority", "status"} and value is not None:
            value = value.value
        setattr(project, key, value)
    start_date = project.start_date
    due_date = project.due_date
    if start_date and due_date and due_date < start_date:
        raise HTTPException(status_code=422, detail="Due date cannot be before the start date")
    if changes:
        record_activity(
            db,
            organization_id=project.organization_id,
            actor_id=user.id,
            entity_type="project",
            entity_id=project.id,
            action="project.updated",
            details={"fields": sorted(changes)},
        )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Project identifier is already in use") from None
    db.refresh(project)
    return project_summary(project, db)


@router.delete(
    "/projects/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def delete_project(
    project_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    project, actor_membership, project_membership = project_access(project_id, user, db)
    if actor_membership.role not in {
        OrganizationRole.OWNER.value,
        OrganizationRole.ADMIN.value,
    }:
        require_project_manager(actor_membership, project_membership)
        raise HTTPException(status_code=403, detail="Only organization owners and admins can delete projects")
    record_activity(
        db,
        organization_id=project.organization_id,
        actor_id=user.id,
        entity_type="project",
        entity_id=project.id,
        action="project.deleted",
        details={"name": project.name},
    )
    db.delete(project)
    db.commit()


@router.get("/projects/{project_id}/members")
def list_project_members(
    project_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, str]]:
    project_access(project_id, user, db)
    members = db.scalars(
        select(ProjectMembership)
        .where(ProjectMembership.project_id == project_id)
        .order_by(ProjectMembership.created_at)
    ).all()
    return [
        {
            "id": str(member.user.id),
            "email": member.user.email,
            "display_name": member.user.display_name,
        }
        for member in members
    ]


@router.post(
    "/projects/{project_id}/members",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def add_project_member(
    project_id: UUID,
    payload: ProjectMemberCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    target_id = payload.user_id
    project, organization_membership, project_membership = project_access(
        project_id, user, db
    )
    require_project_manager(organization_membership, project_membership)
    target_org_membership = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == project.organization_id,
            OrganizationMembership.user_id == target_id,
        )
    )
    if target_org_membership is None:
        raise HTTPException(status_code=404, detail="Organization member not found")
    existing = db.scalar(
        select(ProjectMembership.id).where(
            ProjectMembership.project_id == project.id,
            ProjectMembership.user_id == target_id,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="User is already a project member")
    new_membership = ProjectMembership(
        project_id=project.id,
        user_id=target_id,
        added_by_id=user.id,
    )
    db.add(new_membership)
    record_activity(
        db,
        organization_id=project.organization_id,
        actor_id=user.id,
        entity_type="project",
        entity_id=project.id,
        action="project.member_added",
        details={"user_id": str(target_id)},
    )
    db.commit()
    return {"user_id": str(target_id), "project_id": str(project.id)}


@router.delete(
    "/projects/{project_id}/members/{member_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def remove_project_member(
    project_id: UUID,
    member_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    project, organization_membership, project_membership = project_access(
        project_id, user, db
    )
    require_project_manager(organization_membership, project_membership)
    target = db.scalar(
        select(ProjectMembership).where(
            ProjectMembership.project_id == project.id,
            ProjectMembership.user_id == member_id,
        )
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Project member not found")
    db.delete(target)
    record_activity(
        db,
        organization_id=project.organization_id,
        actor_id=user.id,
        entity_type="project",
        entity_id=project.id,
        action="project.member_removed",
        details={"user_id": str(member_id)},
    )
    db.commit()


@router.get("/projects/{project_id}/activity")
def project_activity(
    project_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> list[dict[str, object]]:
    project, _, _ = project_access(project_id, user, db)
    project_task_ids = select(Task.id).where(
        Task.project_id == project.id,
        Task.organization_id == project.organization_id,
    )
    logs = db.scalars(
        select(ActivityLog)
        .where(
            ActivityLog.organization_id == project.organization_id,
            or_(
                (ActivityLog.entity_type == "project") & (ActivityLog.entity_id == project.id),
                (ActivityLog.entity_type == "task") & ActivityLog.entity_id.in_(project_task_ids),
            ),
        )
        .order_by(ActivityLog.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return [
        {
            "id": str(item.id),
            "actor_id": str(item.actor_id) if item.actor_id else None,
            "action": item.action,
            "details": item.details,
            "created_at": item.created_at,
        }
        for item in logs
    ]
