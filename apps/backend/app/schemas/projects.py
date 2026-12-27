from datetime import date
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.db.models import Priority, ProjectStatus


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=10000)
    identifier: str | None = Field(default=None, min_length=2, max_length=12, pattern=r"^[A-Za-z][A-Za-z0-9]{1,11}$")
    start_date: date | None = None
    due_date: date | None = None
    priority: Priority = Priority.MEDIUM
    status: ProjectStatus = ProjectStatus.PLANNING

    @model_validator(mode="after")
    def validate_date_range(self):
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("Due date cannot be before the start date")
        self.name = self.name.strip()
        self.description = self.description.strip()
        if self.identifier:
            self.identifier = self.identifier.upper()
        return self


class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=10000)
    identifier: str | None = Field(default=None, min_length=2, max_length=12, pattern=r"^[A-Za-z][A-Za-z0-9]{1,11}$")
    start_date: date | None = None
    due_date: date | None = None
    priority: Priority | None = None
    status: ProjectStatus | None = None

    @model_validator(mode="after")
    def normalize_and_validate(self):
        if self.name is not None:
            self.name = self.name.strip()
        if self.description is not None:
            self.description = self.description.strip()
        if self.identifier is not None:
            self.identifier = self.identifier.upper()
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("Due date cannot be before the start date")
        return self


class ProjectMemberCreateRequest(BaseModel):
    user_id: UUID


class TaskCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(default="", max_length=10000)
    assigned_user_id: UUID | None = None
    priority: Priority = Priority.MEDIUM
    status: str = "backlog"
    start_date: date | None = None
    due_date: date | None = None
    estimated_effort: float | None = Field(default=None, ge=0, le=100000)
    labels: list[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def normalize_and_validate(self):
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("Due date cannot be before the start date")
        self.title = self.title.strip()
        self.description = self.description.strip()
        self.labels = list(dict.fromkeys(label.strip() for label in self.labels if label.strip()))
        if len(self.labels) > 20 or any(len(label) > 40 for label in self.labels):
            raise ValueError("Tasks support up to 20 labels, each at most 40 characters")
        if self.status not in {"backlog", "todo", "in_progress", "in_review", "done"}:
            raise ValueError("Invalid task status")
        return self


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=10000)
    assigned_user_id: UUID | None = None
    priority: Priority | None = None
    status: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    estimated_effort: float | None = Field(default=None, ge=0, le=100000)
    labels: list[str] | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def normalize_and_validate(self):
        if self.title is not None:
            self.title = self.title.strip()
        if self.description is not None:
            self.description = self.description.strip()
        if self.labels is not None:
            self.labels = list(dict.fromkeys(label.strip() for label in self.labels if label.strip()))
            if len(self.labels) > 20 or any(len(label) > 40 for label in self.labels):
                raise ValueError("Tasks support up to 20 labels, each at most 40 characters")
        if self.status is not None and self.status not in {
            "backlog", "todo", "in_progress", "in_review", "done"
        }:
            raise ValueError("Invalid task status")
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("Due date cannot be before the start date")
        return self
