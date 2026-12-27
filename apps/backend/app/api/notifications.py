from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, update, func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.db.models import Notification, OrganizationMembership, User, utc_now
from app.db.session import get_db

router = APIRouter(prefix="/notifications", tags=["notifications"])


def visible_notifications(user_id: UUID):
    organization_ids = select(OrganizationMembership.organization_id).where(
        OrganizationMembership.user_id == user_id
    )
    return select(Notification).where(
        Notification.user_id == user_id,
        Notification.organization_id.in_(organization_ids),
    )


@router.get("")
def list_notifications(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    unread_only: bool = False,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> dict[str, object]:
    statement = visible_notifications(user.id)
    if unread_only:
        statement = statement.where(Notification.read_at.is_(None))
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    unread_count = db.scalar(
        select(func.count(Notification.id)).where(
            Notification.user_id == user.id,
            Notification.organization_id.in_(
                select(OrganizationMembership.organization_id).where(
                    OrganizationMembership.user_id == user.id
                )
            ),
            Notification.read_at.is_(None),
        )
    ) or 0
    items = db.scalars(
        statement.order_by(Notification.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "id": str(item.id),
                "organization_id": str(item.organization_id),
                "user_id": str(item.user_id),
                "actor_id": str(item.actor_id) if item.actor_id else None,
                "kind": item.kind,
                "title": item.title,
                "message": item.message,
                "entity_type": item.entity_type,
                "entity_id": str(item.entity_id) if item.entity_id else None,
                "read_at": item.read_at,
                "created_at": item.created_at,
            }
            for item in items
        ],
        "total": total,
        "unread_count": unread_count,
        "offset": offset,
        "limit": limit,
    }


@router.patch("/{notification_id}/read", dependencies=[Depends(require_csrf)])
def mark_notification_read(
    notification_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    notification = db.scalar(
        visible_notifications(user.id).where(Notification.id == notification_id)
    )
    if notification is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    notification.read_at = utc_now()
    db.commit()
    return {"id": str(notification.id), "read_at": notification.read_at}


@router.post("/read-all", status_code=200, dependencies=[Depends(require_csrf)])
def mark_all_notifications_read(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    result = db.execute(
        update(Notification)
        .where(
            Notification.user_id == user.id,
            Notification.organization_id.in_(
                select(OrganizationMembership.organization_id).where(
                    OrganizationMembership.user_id == user.id
                )
            ),
            Notification.read_at.is_(None),
        )
        .values(read_at=utc_now())
    )
    db.commit()
    return {"updated": result.rowcount or 0}
