from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.db.models import Organization, OrganizationMembership, User
from app.db.session import get_db
from app.schemas.auth import UserProfileUpdateRequest

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me")
def get_me(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    memberships = db.scalars(
        select(OrganizationMembership).where(OrganizationMembership.user_id == user.id)
    ).all()
    organizations = []
    for membership in memberships:
        organization = db.get(Organization, membership.organization_id)
        if organization is not None:
            organizations.append(
                {
                    "id": str(organization.id),
                    "name": organization.name,
                    "slug": organization.slug,
                    "role": membership.role,
                }
            )
    return {
        "id": str(user.id),
        "email": user.email,
        "display_name": user.display_name,
        "avatar_url": user.avatar_url,
        "organizations": organizations,
    }


@router.patch("/me", dependencies=[Depends(require_csrf)])
def update_me(
    payload: UserProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    if payload.display_name is None and payload.avatar_url is None:
        raise HTTPException(status_code=422, detail="Provide a profile field to update")
    if payload.display_name is not None:
        user.display_name = payload.display_name.strip()
    if payload.avatar_url is not None:
        if payload.avatar_url and not payload.avatar_url.startswith("https://"):
            raise HTTPException(status_code=422, detail="Profile picture URL must use HTTPS")
        user.avatar_url = payload.avatar_url
    db.commit()
    return {
        "id": str(user.id),
        "email": user.email,
        "display_name": user.display_name,
        "avatar_url": user.avatar_url,
    }
