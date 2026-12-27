from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.db.models import OrganizationRole


class InvitationRegistrationRequest(BaseModel):
    display_name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("display_name")
    @classmethod
    def normalize_display_name(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 2:
            raise ValueError("Display name must contain at least two non-whitespace characters")
        return normalized


class InvitationCreateRequest(BaseModel):
    email: EmailStr
    role: OrganizationRole

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class MemberRoleUpdateRequest(BaseModel):
    role: OrganizationRole


class TeamCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=60)


class TeamUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=60)


class TeamMemberCreateRequest(BaseModel):
    user_id: UUID


class InvitationResponse(BaseModel):
    id: str
    email: str
    role: str
    status: str
    expires_at: str
    invitation_token: str | None = None
