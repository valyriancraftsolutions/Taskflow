import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.db.models import (
    Comment,
    OrganizationRole,
    ProjectMembership,
    Task,
    User,
)
from app.db.session import get_db
from app.schemas.collaboration import CommentCreateRequest, CommentUpdateRequest
from app.services.activity import notify_user, record_activity
from app.services.permissions import task_access

router = APIRouter(tags=["comments"])


def comment_response(comment: Comment) -> dict[str, object]:
    return {
        "id": str(comment.id),
        "task_id": str(comment.task_id),
        "author_id": str(comment.author_id),
        "author_name": comment.author.display_name,
        "body": comment.body,
        "mentions": comment.mentions,
        "created_at": comment.created_at,
        "updated_at": comment.updated_at,
    }


def resolve_mentions(
    body: str,
    task: Task,
    db: Session,
) -> list[User]:
    handles = {
        match.group(1).casefold()
        for match in re.finditer(r"(?<![\w])@([A-Za-z0-9_.-]{1,64})", body)
    }
    if not handles:
        return []
    members = db.scalars(
        select(ProjectMembership)
        .where(ProjectMembership.project_id == task.project_id)
    ).all()
    mentioned = []
    for membership in members:
        user = membership.user
        email_handle = user.email.split("@", maxsplit=1)[0].casefold()
        name_handle = re.sub(r"\s+", ".", user.display_name.strip()).casefold()
        if email_handle in handles or name_handle in handles:
            mentioned.append(user)
    return mentioned


@router.get("/tasks/{task_id}/comments")
def list_comments(
    task_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    task_access(task_id, user, db)
    comments = db.scalars(
        select(Comment)
        .where(Comment.task_id == task_id)
        .order_by(Comment.created_at, Comment.id)
    ).all()
    return [comment_response(comment) for comment in comments]


@router.post(
    "/tasks/{task_id}/comments",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_comment(
    task_id: UUID,
    payload: CommentCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    task, project, organization_membership, _ = task_access(task_id, user, db)
    if organization_membership.role == OrganizationRole.VIEWER.value:
        raise HTTPException(status_code=403, detail="Viewers cannot comment on tasks")
    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=422, detail="Comment cannot be blank")
    mentioned_users = resolve_mentions(body, task, db)
    comment = Comment(
        organization_id=task.organization_id,
        task_id=task.id,
        author_id=user.id,
        body=body,
        mentions=[str(mentioned.id) for mentioned in mentioned_users],
    )
    db.add(comment)
    db.flush()
    record_activity(
        db,
        organization_id=task.organization_id,
        actor_id=user.id,
        entity_type="task",
        entity_id=task.id,
        action="comment.created",
        details={"comment_id": str(comment.id)},
    )

    participants = {
        membership.user_id
        for membership in db.scalars(
            select(ProjectMembership).where(
                ProjectMembership.project_id == project.id
            )
        ).all()
    }
    if task.assigned_user_id:
        participants.add(task.assigned_user_id)
    participants.update(mentioned.id for mentioned in mentioned_users)
    mentioned_ids = {mentioned.id for mentioned in mentioned_users}
    for participant_id in participants - {user.id}:
        notify_user(
            db,
            organization_id=task.organization_id,
            user_id=participant_id,
            actor_id=user.id,
            kind="comment_mention" if participant_id in mentioned_ids else "task_comment",
            title=f"{user.display_name} commented on a task",
            message=task.title,
            entity_type="task",
            entity_id=task.id,
        )
    db.commit()
    db.refresh(comment)
    return comment_response(comment)


@router.patch(
    "/comments/{comment_id}",
    dependencies=[Depends(require_csrf)],
)
def update_comment(
    comment_id: UUID,
    payload: CommentUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    comment = db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    task_access(comment.task_id, user, db)
    if comment.author_id != user.id:
        raise HTTPException(status_code=404, detail="Comment not found")
    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=422, detail="Comment cannot be blank")
    comment.body = body
    record_activity(
        db,
        organization_id=comment.organization_id,
        actor_id=user.id,
        entity_type="task",
        entity_id=comment.task_id,
        action="comment.updated",
        details={"comment_id": str(comment.id)},
    )
    db.commit()
    db.refresh(comment)
    return comment_response(comment)


@router.delete(
    "/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def delete_comment(
    comment_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    comment = db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    task_access(comment.task_id, user, db)
    if comment.author_id != user.id:
        raise HTTPException(status_code=404, detail="Comment not found")
    record_activity(
        db,
        organization_id=comment.organization_id,
        actor_id=user.id,
        entity_type="task",
        entity_id=comment.task_id,
        action="comment.deleted",
        details={"comment_id": str(comment.id)},
    )
    db.delete(comment)
    db.commit()
