from uuid import UUID

from sqlalchemy.orm import Session

from app.db.models import ActivityLog, Notification


def record_activity(
    db: Session,
    *,
    organization_id: UUID,
    actor_id: UUID | None,
    entity_type: str,
    entity_id: UUID,
    action: str,
    details: dict[str, object] | None = None,
) -> None:
    db.add(
        ActivityLog(
            organization_id=organization_id,
            actor_id=actor_id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            details=details or {},
        )
    )


def notify_user(
    db: Session,
    *,
    organization_id: UUID,
    user_id: UUID,
    actor_id: UUID | None,
    kind: str,
    title: str,
    message: str,
    entity_type: str | None,
    entity_id: UUID | None,
    dedupe_key: str | None = None,
) -> None:
    db.add(
        Notification(
            organization_id=organization_id,
            user_id=user_id,
            actor_id=actor_id,
            kind=kind,
            title=title,
            message=message,
            entity_type=entity_type,
            entity_id=entity_id,
            dedupe_key=dedupe_key,
        )
    )
