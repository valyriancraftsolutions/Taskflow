from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.db.models import (
    ActivityLog,
    Label,
    Notification,
    OrganizationMembership,
    OrganizationRole,
    Priority,
    ProjectMembership,
    Task,
    TaskStatus,
    User,
)
from app.db.session import get_db
from app.schemas.projects import TaskCreateRequest, TaskUpdateRequest
from app.services.activity import notify_user, record_activity
from app.services.permissions import (
    project_access,
    require_project_manager,
    require_task_editor,
    task_access,
)
from app.api.dashboard import accessible_project_ids

router = APIRouter(tags=["tasks"])


def task_summary(task: Task) -> dict[str, object]:
    return {
        "id": str(task.id),
        "organization_id": str(task.organization_id),
        "project_id": str(task.project_id),
        "identifier": task.identifier,
        "title": task.title,
        "description": task.description,
        "assigned_user_id": str(task.assigned_user_id) if task.assigned_user_id else None,
        "assignee_name": task.assignee.display_name if task.assignee else None,
        "created_by_id": str(task.created_by_id),
        "priority": task.priority,
        "status": task.status,
        "start_date": task.start_date,
        "due_date": task.due_date,
        "estimated_effort": float(task.estimated_effort) if task.estimated_effort is not None else None,
        "labels": [
            {"id": str(label.id), "name": label.name, "color": label.color}
            for label in task.labels
        ],
        "created_at": task.created_at,
        "updated_at": task.updated_at,
    }


def task_labels(
    project_id: UUID,
    organization_id: UUID,
    names: list[str],
    db: Session,
) -> list[Label]:
    labels: list[Label] = []
    for name in names:
        label = db.scalar(
            select(Label).where(
                Label.organization_id == organization_id,
                Label.name == name,
            )
        )
        if label is None:
            label = Label(organization_id=organization_id, name=name)
            db.add(label)
            db.flush()
        labels.append(label)
    return labels


def validate_assignee(
    project_id: UUID,
    organization_id: UUID,
    assignee_id: UUID | None,
    db: Session,
) -> None:
    if assignee_id is None:
        return
    membership = db.scalar(
        select(OrganizationMembership.id).where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.user_id == assignee_id,
        )
    )
    project_membership = db.scalar(
        select(ProjectMembership.id).where(
            ProjectMembership.project_id == project_id,
            ProjectMembership.user_id == assignee_id,
        )
    )
    if membership is None or project_membership is None:
        raise HTTPException(status_code=422, detail="Assignee must be a member of this project")


@router.get("/tasks")
def list_my_tasks(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    assigned_to_me: bool = False,
    status_filter: TaskStatus | None = Query(default=None, alias="status"),
    priority: Priority | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> dict[str, object]:
    project_ids = accessible_project_ids(user, db)
    statement = select(Task).where(Task.project_id.in_(project_ids))
    if assigned_to_me:
        statement = statement.where(Task.assigned_user_id == user.id)
    if status_filter is not None:
        statement = statement.where(Task.status == status_filter.value)
    if priority is not None:
        statement = statement.where(Task.priority == priority.value)
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    tasks = db.scalars(
        statement.order_by(Task.updated_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [task_summary(task) for task in tasks],
        "total": total,
        "offset": offset,
        "limit": limit,
    }


@router.post(
    "/projects/{project_id}/tasks",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_task(
    project_id: UUID,
    payload: TaskCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    project, membership, project_membership = project_access(project_id, user, db)
    if membership.role == OrganizationRole.VIEWER.value:
        raise HTTPException(status_code=403, detail="Viewers cannot create tasks")
    if membership.role in {
        OrganizationRole.MEMBER.value,
        OrganizationRole.PROJECT_MANAGER.value,
    } and project_membership is None:
        raise HTTPException(status_code=403, detail="Project membership required")

    assigned_user_id = payload.assigned_user_id
    if membership.role == OrganizationRole.MEMBER.value and assigned_user_id not in {None, user.id}:
        raise HTTPException(status_code=403, detail="Members may only assign tasks to themselves")
    validate_assignee(project.id, project.organization_id, assigned_user_id, db)

    task = Task(
        organization_id=project.organization_id,
        project_id=project.id,
        identifier=f"{project.identifier}-{uuid4().hex[:8].upper()}",
        title=payload.title,
        description=payload.description,
        assigned_user_id=assigned_user_id,
        created_by_id=user.id,
        priority=payload.priority.value,
        status=payload.status,
        start_date=payload.start_date,
        due_date=payload.due_date,
        estimated_effort=Decimal(str(payload.estimated_effort)) if payload.estimated_effort is not None else None,
    )
    task.labels = task_labels(
        project.id,
        project.organization_id,
        payload.labels,
        db,
    )
    db.add(task)
    db.flush()
    record_activity(
        db,
        organization_id=project.organization_id,
        actor_id=user.id,
        entity_type="task",
        entity_id=task.id,
        action="task.created",
        details={"title": task.title, "project_id": str(project.id)},
    )
    if assigned_user_id and assigned_user_id != user.id:
        notify_user(
            db,
            organization_id=project.organization_id,
            user_id=assigned_user_id,
            actor_id=user.id,
            kind="task_assigned",
            title="A task was assigned to you",
            message=task.title,
            entity_type="task",
            entity_id=task.id,
        )
        record_activity(
            db,
            organization_id=project.organization_id,
            actor_id=user.id,
            entity_type="task",
            entity_id=task.id,
            action="task.assigned",
            details={"assigned_user_id": str(assigned_user_id)},
        )
    db.commit()
    db.refresh(task)
    return task_summary(task)


@router.get("/projects/{project_id}/tasks")
def list_tasks(
    project_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    status_filter: TaskStatus | None = Query(default=None, alias="status"),
    priority: Priority | None = None,
    assignee_id: UUID | None = None,
    label: str | None = Query(default=None, max_length=40),
    due_before: date | None = None,
    search: str | None = Query(default=None, max_length=100),
    sort_by: Literal["created_at", "updated_at", "due_date", "priority", "title"] = "updated_at",
    order: Literal["asc", "desc"] = "desc",
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> dict[str, object]:
    project, _, _ = project_access(project_id, user, db)
    statement = select(Task).where(
        Task.project_id == project.id,
        Task.organization_id == project.organization_id,
    )
    if status_filter is not None:
        statement = statement.where(Task.status == status_filter.value)
    if priority is not None:
        statement = statement.where(Task.priority == priority.value)
    if assignee_id is not None:
        statement = statement.where(Task.assigned_user_id == assignee_id)
    if due_before is not None:
        statement = statement.where(Task.due_date <= due_before)
    if label:
        statement = statement.join(Task.labels).where(Label.name == label)
    if search:
        pattern = f"%{search.strip()}%"
        statement = statement.where(
            or_(Task.title.ilike(pattern), Task.identifier.ilike(pattern))
        )
    count = db.scalar(
        select(func.count(func.distinct(Task.id))).select_from(statement.subquery())
    ) or 0
    sort_column = getattr(Task, sort_by)
    sort_expression = sort_column.asc() if order == "asc" else sort_column.desc()
    tasks = db.scalars(
        statement.order_by(sort_expression, Task.id).offset(offset).limit(limit)
    ).unique().all()
    return {
        "items": [task_summary(task) for task in tasks],
        "total": count,
        "offset": offset,
        "limit": limit,
    }


@router.get("/tasks/{task_id}")
def get_task(
    task_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    task, _, _, _ = task_access(task_id, user, db)
    return task_summary(task)


@router.patch(
    "/tasks/{task_id}",
    dependencies=[Depends(require_csrf)],
)
def update_task(
    task_id: UUID,
    payload: TaskUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    task, project, membership, project_membership = task_access(task_id, user, db)
    changes = payload.model_dump(exclude_unset=True)
    require_task_editor(
        membership,
        project_membership,
        task=task,
        user=user,
        changes=set(changes),
    )
    if not changes:
        raise HTTPException(status_code=422, detail="Provide at least one task field to update")

    old_status = task.status
    old_assignee_id = task.assigned_user_id
    if "assigned_user_id" in changes:
        assignee_id = changes["assigned_user_id"]
        if membership.role == OrganizationRole.MEMBER.value:
            raise HTTPException(status_code=403, detail="Members cannot reassign tasks")
        validate_assignee(project.id, project.organization_id, assignee_id, db)
    if "labels" in changes and changes["labels"] is not None:
        task.labels = task_labels(
            project.id,
            project.organization_id,
            changes.pop("labels"),
            db,
        )
    for key, value in changes.items():
        if key == "priority" and value is not None:
            value = value.value
        if key == "title" and value is not None:
            value = value.strip()
        if key == "description" and value is not None:
            value = value.strip()
        setattr(task, key, value)
    if task.start_date and task.due_date and task.due_date < task.start_date:
        raise HTTPException(status_code=422, detail="Due date cannot be before the start date")

    details: dict[str, object] = {}
    if old_status != task.status:
        details["status"] = {"from": old_status, "to": task.status}
        record_activity(
            db,
            organization_id=task.organization_id,
            actor_id=user.id,
            entity_type="task",
            entity_id=task.id,
            action="task.status_changed",
            details={"from": old_status, "to": task.status},
        )
    if old_assignee_id != task.assigned_user_id:
        details["assignee"] = {
            "from": str(old_assignee_id) if old_assignee_id else None,
            "to": str(task.assigned_user_id) if task.assigned_user_id else None,
        }
        record_activity(
            db,
            organization_id=task.organization_id,
            actor_id=user.id,
            entity_type="task",
            entity_id=task.id,
            action="task.assignment_changed",
            details=details["assignee"],
        )
        if task.assigned_user_id and task.assigned_user_id != user.id:
            notify_user(
                db,
                organization_id=task.organization_id,
                user_id=task.assigned_user_id,
                actor_id=user.id,
                kind="task_assigned",
                title="A task was assigned to you",
                message=task.title,
                entity_type="task",
                entity_id=task.id,
            )
    if changes:
        record_activity(
            db,
            organization_id=task.organization_id,
            actor_id=user.id,
            entity_type="task",
            entity_id=task.id,
            action="task.updated",
            details={"fields": sorted(changes)},
        )
    db.commit()
    db.refresh(task)
    return task_summary(task)


@router.delete(
    "/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def delete_task(
    task_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    task, project, membership, project_membership = task_access(task_id, user, db)
    require_project_manager(membership, project_membership)
    record_activity(
        db,
        organization_id=task.organization_id,
        actor_id=user.id,
        entity_type="task",
        entity_id=task.id,
        action="task.deleted",
        details={"title": task.title, "project_id": str(project.id)},
    )
    db.delete(task)
    db.commit()


@router.get("/tasks/{task_id}/activity")
def task_activity(
    task_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> list[dict[str, object]]:
    task, _, _, _ = task_access(task_id, user, db)
    logs = db.scalars(
        select(ActivityLog)
        .where(
            ActivityLog.organization_id == task.organization_id,
            ActivityLog.entity_type == "task",
            ActivityLog.entity_id == task.id,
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
