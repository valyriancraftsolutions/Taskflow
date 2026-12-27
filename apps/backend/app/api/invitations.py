from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.auth import set_session_cookies
from app.api.deps import get_current_user, require_csrf
from app.core.config import get_settings
from app.core.security import hash_password, hash_token, new_token
from app.db.models import (
    Invitation,
    InvitationStatus,
    OrganizationMembership,
    User,
    UserSession,
    utc_now,
)
from app.db.session import get_db
from app.schemas.organizations import InvitationRegistrationRequest

router = APIRouter(prefix="/invitations", tags=["invitations"])


def get_pending_invitation(token_hash: str, db: Session) -> Invitation:
    invitation = db.scalar(
        select(Invitation).where(
            Invitation.token_hash == token_hash,
            Invitation.status == InvitationStatus.PENDING.value,
        )
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= utc_now():
        invitation.status = InvitationStatus.REVOKED.value
        db.commit()
        raise HTTPException(status_code=410, detail="Invitation has expired")
    return invitation


@router.get("/{token}")
def preview_invitation(
    token: str,
    db: Session = Depends(get_db),
) -> dict[str, str | datetime]:
    invitation = get_pending_invitation(hash_token(token), db)
    return {
        "organization_id": str(invitation.organization_id),
        "organization_name": invitation.organization.name,
        "email": invitation.email,
        "role": invitation.role,
        "expires_at": invitation.expires_at,
    }


@router.post(
    "/{token}/register",
    status_code=status.HTTP_201_CREATED,
)
def register_from_invitation(
    token: str,
    payload: InvitationRegistrationRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    invitation = get_pending_invitation(hash_token(token), db)
    if db.scalar(select(User.id).where(User.email == invitation.email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists for this invitation. Sign in to accept it.",
        )

    session_token = new_token()
    csrf_token = new_token()
    settings = get_settings()
    user = User(
        email=invitation.email,
        display_name=payload.display_name,
        hashed_password=hash_password(payload.password),
    )
    invitation.status = InvitationStatus.ACCEPTED.value
    invitation.accepted_at = utc_now()
    db.add(user)
    db.flush()
    membership = OrganizationMembership(
        organization_id=invitation.organization_id,
        user_id=user.id,
        role=invitation.role,
    )
    session_record = UserSession(
        user_id=user.id,
        token_hash=hash_token(session_token),
        csrf_token_hash=hash_token(csrf_token),
        expires_at=utc_now() + timedelta(hours=settings.session_ttl_hours),
    )
    db.add_all([membership, session_record])
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This invitation could not be accepted. It may already have been used.",
        ) from None

    set_session_cookies(response, session_token, csrf_token)
    return {
        "user_id": str(user.id),
        "organization_id": str(invitation.organization_id),
        "role": invitation.role,
    }


@router.post("/{token}/accept", dependencies=[Depends(require_csrf)])
def accept_invitation(
    token: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    invitation = get_pending_invitation(hash_token(token), db)
    if invitation.email != user.email:
        raise HTTPException(status_code=404, detail="Invitation not found")

    existing = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == invitation.organization_id,
            OrganizationMembership.user_id == user.id,
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="You are already a member of this organization")

    membership = OrganizationMembership(
        organization_id=invitation.organization_id,
        user_id=user.id,
        role=invitation.role,
    )
    invitation.status = InvitationStatus.ACCEPTED.value
    invitation.accepted_at = datetime.now(timezone.utc)
    db.add(membership)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="You are already a member of this organization",
        ) from None
    return {
        "organization_id": str(invitation.organization_id),
        "role": invitation.role,
        "status": InvitationStatus.ACCEPTED.value,
    }


@router.post("/{token}/reject", dependencies=[Depends(require_csrf)])
def reject_invitation(
    token: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    invitation = get_pending_invitation(hash_token(token), db)
    if invitation.email != user.email:
        raise HTTPException(status_code=404, detail="Invitation not found")
    invitation.status = InvitationStatus.REJECTED.value
    db.commit()
    return {"status": InvitationStatus.REJECTED.value}
