from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf, require_org_roles
from app.db.models import (
    ActivityLog,
    OrganizationMembership,
    OrganizationRole,
    OrganizationTeam,
    OrganizationTeamMembership,
    User,
)
from app.db.session import get_db
from app.schemas.organizations import (
    TeamCreateRequest,
    TeamMemberCreateRequest,
    TeamUpdateRequest,
)

router = APIRouter(tags=["teams"])
TEAM_MANAGERS = (OrganizationRole.OWNER, OrganizationRole.ADMIN)


def team_access(
    team_id: UUID,
    user: User,
    db: Session,
) -> tuple[OrganizationTeam, OrganizationMembership]:
    team = db.get(OrganizationTeam, team_id)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    membership = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == team.organization_id,
            OrganizationMembership.user_id == user.id,
        )
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Team not found")
    return team, membership


def require_team_manager(membership: OrganizationMembership) -> None:
    if membership.role not in {role.value for role in TEAM_MANAGERS}:
        raise HTTPException(status_code=403, detail="Team management permission required")


def record_team_activity(
    db: Session,
    organization_id: UUID,
    actor_id: UUID,
    team_id: UUID,
    action: str,
    details: dict[str, str] | None = None,
) -> None:
    db.add(
        ActivityLog(
            organization_id=organization_id,
            actor_id=actor_id,
            entity_type="team",
            entity_id=team_id,
            action=action,
            details=details or {},
        )
    )


@router.get("/organizations/{organization_id}/teams")
def list_teams(
    organization_id: UUID,
    _: OrganizationMembership = Depends(
        require_org_roles(
            OrganizationRole.OWNER,
            OrganizationRole.ADMIN,
            OrganizationRole.PROJECT_MANAGER,
            OrganizationRole.MEMBER,
            OrganizationRole.VIEWER,
        )
    ),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    rows = db.execute(
        select(OrganizationTeam, func.count(OrganizationTeamMembership.id))
        .outerjoin(
            OrganizationTeamMembership,
            OrganizationTeamMembership.team_id == OrganizationTeam.id,
        )
        .where(OrganizationTeam.organization_id == organization_id)
        .group_by(OrganizationTeam.id)
        .order_by(OrganizationTeam.name)
    ).all()
    return [
        {
            "id": str(team.id),
            "name": team.name,
            "member_count": member_count,
            "created_at": team.created_at.isoformat(),
        }
        for team, member_count in rows
    ]


@router.post(
    "/organizations/{organization_id}/teams",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_team(
    organization_id: UUID,
    payload: TeamCreateRequest,
    actor: OrganizationMembership = Depends(require_org_roles(*TEAM_MANAGERS)),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    team = OrganizationTeam(organization_id=organization_id, name=payload.name)
    db.add(team)
    try:
        db.flush()
        record_team_activity(
            db,
            organization_id,
            user.id,
            team.id,
            "team.created",
            {"name": team.name, "role": actor.role},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A team with that name already exists") from None
    db.refresh(team)
    return {
        "id": str(team.id),
        "name": team.name,
        "member_count": 0,
        "created_at": team.created_at.isoformat(),
    }


@router.patch(
    "/teams/{team_id}",
    dependencies=[Depends(require_csrf)],
)
def update_team(
    team_id: UUID,
    payload: TeamUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    team, membership = team_access(team_id, user, db)
    require_team_manager(membership)
    previous_name = team.name
    team.name = payload.name
    record_team_activity(
        db,
        team.organization_id,
        user.id,
        team.id,
        "team.updated",
        {"previous_name": previous_name, "name": team.name},
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A team with that name already exists") from None
    return {"id": str(team.id), "name": team.name}


@router.delete(
    "/teams/{team_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def delete_team(
    team_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team, membership = team_access(team_id, user, db)
    require_team_manager(membership)
    record_team_activity(
        db,
        team.organization_id,
        user.id,
        team.id,
        "team.deleted",
        {"name": team.name},
    )
    db.delete(team)
    db.commit()


@router.get("/teams/{team_id}/members")
def list_team_members(
    team_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, str]]:
    team, _ = team_access(team_id, user, db)
    rows = db.execute(
        select(OrganizationTeamMembership, User, OrganizationMembership.role)
        .join(User, User.id == OrganizationTeamMembership.user_id)
        .join(
            OrganizationMembership,
            (OrganizationMembership.user_id == User.id)
            & (OrganizationMembership.organization_id == team.organization_id),
        )
        .where(OrganizationTeamMembership.team_id == team.id)
        .order_by(User.display_name)
    ).all()
    return [
        {
            "id": str(member.id),
            "user_id": str(person.id),
            "display_name": person.display_name,
            "email": person.email,
            "role": role,
            "created_at": member.created_at.isoformat(),
        }
        for member, person, role in rows
    ]


@router.post(
    "/teams/{team_id}/members",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def add_team_member(
    team_id: UUID,
    payload: TeamMemberCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    team, membership = team_access(team_id, user, db)
    require_team_manager(membership)
    organization_member = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == team.organization_id,
            OrganizationMembership.user_id == payload.user_id,
        )
    )
    if organization_member is None:
        raise HTTPException(status_code=404, detail="Organization member not found")
    existing = db.scalar(
        select(OrganizationTeamMembership.id).where(
            OrganizationTeamMembership.team_id == team.id,
            OrganizationTeamMembership.user_id == payload.user_id,
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="User is already on this team")
    team_member = OrganizationTeamMembership(
        team_id=team.id,
        organization_id=team.organization_id,
        user_id=payload.user_id,
        added_by_id=user.id,
    )
    db.add(team_member)
    record_team_activity(
        db,
        team.organization_id,
        user.id,
        team.id,
        "team.member_added",
        {"user_id": str(payload.user_id)},
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="User is already on this team") from None
    return {"team_id": str(team.id), "user_id": str(payload.user_id)}


@router.delete(
    "/teams/{team_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def remove_team_member(
    team_id: UUID,
    user_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team, membership = team_access(team_id, user, db)
    require_team_manager(membership)
    team_member = db.scalar(
        select(OrganizationTeamMembership).where(
            OrganizationTeamMembership.team_id == team.id,
            OrganizationTeamMembership.user_id == user_id,
        )
    )
    if team_member is None:
        raise HTTPException(status_code=404, detail="Team member not found")
    record_team_activity(
        db,
        team.organization_id,
        user.id,
        team.id,
        "team.member_removed",
        {"user_id": str(user_id)},
    )
    db.delete(team_member)
    db.commit()
