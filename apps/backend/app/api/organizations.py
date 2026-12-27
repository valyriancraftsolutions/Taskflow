import re
from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import (
    current_membership,
    get_current_user,
    require_csrf,
    require_org_roles,
)
from app.core.config import get_settings
from app.core.security import hash_token, new_token
from app.db.models import (
    Invitation,
    InvitationStatus,
    Organization,
    OrganizationMembership,
    OrganizationRole,
    User,
    utc_now,
)
from app.db.session import get_db
from app.schemas.auth import OrganizationCreateRequest
from app.schemas.organizations import InvitationCreateRequest, MemberRoleUpdateRequest
from app.services.email import invitation_message, send_message

router = APIRouter(prefix="/organizations", tags=["organizations"])


def make_slug(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug[:120] or "organization"


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_organization(
    payload: OrganizationCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    slug = make_slug(payload.name)
    candidate = slug
    index = 2
    while db.scalar(select(Organization.id).where(Organization.slug == candidate)) is not None:
        candidate = f"{slug[:130]}-{index}"
        index += 1

    organization = Organization(name=payload.name, slug=candidate)
    db.add(organization)
    db.flush()
    db.add(
        OrganizationMembership(
            organization_id=organization.id,
            user_id=user.id,
            role=OrganizationRole.OWNER.value,
        )
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Organization could not be created") from None
    db.refresh(organization)
    return {
        "id": str(organization.id),
        "name": organization.name,
        "slug": organization.slug,
        "role": OrganizationRole.OWNER.value,
    }


@router.get("/{organization_id}")
def get_organization(
    organization_id: UUID,
    membership: OrganizationMembership = Depends(current_membership),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    organization = db.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    return {
        "id": str(organization.id),
        "name": organization.name,
        "slug": organization.slug,
        "role": membership.role,
    }


@router.post(
    "/{organization_id}/invitations",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_invitation(
    organization_id: UUID,
    payload: InvitationCreateRequest,
    membership: OrganizationMembership = Depends(
        require_org_roles(OrganizationRole.OWNER, OrganizationRole.ADMIN)
    ),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    if payload.role == OrganizationRole.OWNER:
        raise HTTPException(status_code=422, detail="Owner role cannot be assigned through an invitation")
    if membership.role == OrganizationRole.ADMIN.value and payload.role == OrganizationRole.ADMIN:
        raise HTTPException(status_code=403, detail="Admins cannot invite another admin")
    existing_user = db.scalar(select(User).where(User.email == payload.email))
    if existing_user and db.scalar(
        select(OrganizationMembership.id).where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.user_id == existing_user.id,
        )
    ):
        raise HTTPException(status_code=409, detail="User is already a member")
    pending = db.scalar(
        select(Invitation.id).where(
            Invitation.organization_id == organization_id,
            Invitation.email == payload.email,
            Invitation.status == InvitationStatus.PENDING.value,
        )
    )
    if pending:
        raise HTTPException(status_code=409, detail="A pending invitation already exists")

    token = new_token()
    invitation = Invitation(
        organization_id=organization_id,
        email=payload.email,
        role=payload.role.value,
        token_hash=hash_token(token),
        invited_by_id=user.id,
        expires_at=utc_now() + timedelta(days=7),
    )
    db.add(invitation)
    db.flush()
    organization = db.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(status_code=404, detail="Organization not found")

    email_sent = send_message(
        payload.email,
        f"You are invited to {organization.name} on TaskFlow",
        invitation_message(payload.email, organization.name, token),
    )
    settings = get_settings()
    if not email_sent and settings.app_environment != "development":
        db.rollback()
        raise HTTPException(status_code=503, detail="Invitation email is not configured")
    db.commit()
    return {
        "id": str(invitation.id),
        "email": invitation.email,
        "role": invitation.role,
        "status": invitation.status,
        "expires_at": invitation.expires_at.isoformat(),
        "invitation_token": None if email_sent else token,
    }


@router.get("/{organization_id}/members")
def list_members(
    organization_id: UUID,
    _: OrganizationMembership = Depends(current_membership),
    db: Session = Depends(get_db),
) -> list[dict[str, str]]:
    members = db.scalars(
        select(OrganizationMembership)
        .where(OrganizationMembership.organization_id == organization_id)
        .order_by(OrganizationMembership.created_at)
    ).all()
    return [
        {
            "id": str(member.user.id),
            "email": member.user.email,
            "display_name": member.user.display_name,
            "role": member.role,
        }
        for member in members
    ]


@router.patch(
    "/{organization_id}/members/{member_id}",
    dependencies=[Depends(require_csrf)],
)
def update_member_role(
    organization_id: UUID,
    member_id: UUID,
    payload: MemberRoleUpdateRequest,
    actor: OrganizationMembership = Depends(
        require_org_roles(OrganizationRole.OWNER, OrganizationRole.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    target = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.user_id == member_id,
        )
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found")
    if target.role == OrganizationRole.OWNER.value or payload.role == OrganizationRole.OWNER:
        raise HTTPException(status_code=403, detail="Owner role changes require an ownership transfer")
    if actor.role == OrganizationRole.ADMIN.value and (
        target.role == OrganizationRole.ADMIN.value
        or payload.role == OrganizationRole.ADMIN
    ):
        raise HTTPException(status_code=403, detail="Admins cannot manage admin roles")
    target.role = payload.role.value
    db.commit()
    return {"user_id": str(member_id), "role": target.role}


@router.delete(
    "/{organization_id}/members/{member_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def remove_member(
    organization_id: UUID,
    member_id: UUID,
    actor: OrganizationMembership = Depends(
        require_org_roles(OrganizationRole.OWNER, OrganizationRole.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> None:
    target = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.user_id == member_id,
        )
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found")
    if target.role == OrganizationRole.OWNER.value:
        raise HTTPException(status_code=403, detail="Organization owner cannot be removed")
    if actor.role == OrganizationRole.ADMIN.value and target.role == OrganizationRole.ADMIN.value:
        raise HTTPException(status_code=403, detail="Admins cannot remove another admin")
    db.delete(target)
    db.commit()


@router.get("/{organization_id}/invitations")
def list_invitations(
    organization_id: UUID,
    _: OrganizationMembership = Depends(
        require_org_roles(OrganizationRole.OWNER, OrganizationRole.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    invitations = db.scalars(
        select(Invitation)
        .where(Invitation.organization_id == organization_id)
        .order_by(Invitation.created_at.desc())
    ).all()
    return [
        {
            "id": str(invitation.id),
            "email": invitation.email,
            "role": invitation.role,
            "status": invitation.status,
            "expires_at": invitation.expires_at,
            "created_at": invitation.created_at,
        }
        for invitation in invitations
    ]


@router.delete(
    "/{organization_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def revoke_invitation(
    organization_id: UUID,
    invitation_id: UUID,
    _: OrganizationMembership = Depends(
        require_org_roles(OrganizationRole.OWNER, OrganizationRole.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> None:
    invitation = db.scalar(
        select(Invitation).where(
            Invitation.id == invitation_id,
            Invitation.organization_id == organization_id,
            Invitation.status == InvitationStatus.PENDING.value,
        )
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    invitation.status = InvitationStatus.REVOKED.value
    db.commit()
