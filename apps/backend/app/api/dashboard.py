from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.models import (
    ActivityLog,
    Notification,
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

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


def accessible_project_ids(user: User, db: Session) -> list[UUID]:
    memberships = db.scalars(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == user.id
        )
    ).all()
    organization_ids = [
        membership.organization_id
        for membership in memberships
        if membership.role in {OrganizationRole.OWNER.value, OrganizationRole.ADMIN.value}
    ]
    project_ids = set(
        db.scalars(
            select(Project.id).where(Project.organization_id.in_(organization_ids))
        ).all()
    ) if organization_ids else set()
    project_ids.update(
        db.scalars(
            select(ProjectMembership.project_id).where(
                ProjectMembership.user_id == user.id
            )
        ).all()
    )
    return list(project_ids)


@router.get("/summary")
def get_dashboard_summary(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    project_ids = accessible_project_ids(user, db)
    projects = db.scalars(select(Project).where(Project.id.in_(project_ids))).all() if project_ids else []
    tasks = db.scalars(select(Task).where(Task.project_id.in_(project_ids))).all() if project_ids else []
    today = date.today()
    upcoming_limit = today + timedelta(days=7)

    status_counts = {status.value: 0 for status in TaskStatus}
    for task in tasks:
        status_counts[task.status] = status_counts.get(task.status, 0) + 1

    completed_count = sum(task.status == TaskStatus.DONE.value for task in tasks)
    overdue = [
        task for task in tasks
        if task.due_date is not None
        and task.due_date < today
        and task.status != TaskStatus.DONE.value
    ]
    upcoming = [
        task for task in tasks
        if task.due_date is not None
        and today <= task.due_date <= upcoming_limit
        and task.status != TaskStatus.DONE.value
    ]

    task_ids = [task.id for task in tasks]
    project_org_ids = {project.organization_id for project in projects}
    activities = []
    if project_ids:
        activity_filter = or_(
            (ActivityLog.entity_type == "project") & ActivityLog.entity_id.in_(project_ids),
            (ActivityLog.entity_type == "task") & ActivityLog.entity_id.in_(task_ids),
        )
        activities = db.scalars(
            select(ActivityLog)
            .where(
                ActivityLog.organization_id.in_(project_org_ids),
                activity_filter,
            )
            .order_by(ActivityLog.created_at.desc())
            .limit(8)
        ).all()

    unread_count = db.scalar(
        select(func.count(Notification.id)).where(
            Notification.user_id == user.id,
            Notification.read_at.is_(None),
            Notification.organization_id.in_(
                select(OrganizationMembership.organization_id).where(
                    OrganizationMembership.user_id == user.id
                )
            ),
        )
    ) or 0

    progress = []
    for project in sorted(projects, key=lambda value: value.updated_at, reverse=True)[:8]:
        project_tasks = [task for task in tasks if task.project_id == project.id]
        done_count = sum(task.status == TaskStatus.DONE.value for task in project_tasks)
        progress.append(
            {
                "id": str(project.id),
                "name": project.name,
                "identifier": project.identifier,
                "status": project.status,
                "total_tasks": len(project_tasks),
                "completed_tasks": done_count,
                "progress": round(done_count * 100 / len(project_tasks)) if project_tasks else 0,
                "due_date": project.due_date,
            }
        )

    return {
        "total_projects": len(projects),
        "active_projects": sum(project.status == ProjectStatus.ACTIVE.value for project in projects),
        "completed_projects": sum(project.status == ProjectStatus.COMPLETED.value for project in projects),
        "total_tasks": len(tasks),
        "assigned_to_me": sum(task.assigned_user_id == user.id for task in tasks),
        "pending_tasks": sum(task.status != TaskStatus.DONE.value for task in tasks),
        "overdue_tasks": len(overdue),
        "completed_tasks": completed_count,
        "task_status_distribution": status_counts,
        "project_progress": progress,
        "upcoming_deadlines": [
            {
                "id": str(task.id),
                "identifier": task.identifier,
                "title": task.title,
                "project_id": str(task.project_id),
                "due_date": task.due_date,
            }
            for task in sorted(upcoming, key=lambda value: value.due_date or today)[:8]
        ],
        "recent_activity": [
            {
                "id": str(item.id),
                "actor_id": str(item.actor_id) if item.actor_id else None,
                "entity_type": item.entity_type,
                "entity_id": str(item.entity_id),
                "action": item.action,
                "details": item.details,
                "created_at": item.created_at,
            }
            for item in activities
        ],
        "unread_notifications": unread_count,
    }
