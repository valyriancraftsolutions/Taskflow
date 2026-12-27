# TaskFlow

**Organize Work. Track Progress. Deliver Better.**

TaskFlow is a ValyrianCraft project-management application for small software teams. The repository keeps the Next.js frontend and FastAPI backend as separate applications.

## Current status

The MVP foundation and core workflows are implemented: account registration and session auth, organizations and invitations, organization teams with Owner/Admin management, projects, tasks, Kanban/list views, comments, activity, notifications, dashboard summaries, and global search. Team memberships group organization members without granting project access; existing organization roles continue to govern permissions. The responsive workspace navigation includes an organization switcher, expandable project/team groups, and permission-aware team creation. The signed-in application uses a layered dark theme with restrained blue, violet, and teal accents. The API enforces organization and project access. PostgreSQL migrations run automatically when starting the Compose stack.

Production readiness is still in progress. Local Docker/PostgreSQL runtime verification is pending where the Docker daemon is unavailable. Authentication rate limiting is process-local and must be backed by a shared store before running multiple API replicas. Profile pictures currently accept HTTPS URLs; file upload storage is not configured.

## Requirements

- Docker Desktop with Docker Compose, or Node.js 22+ and Python 3.10+ for running each app directly.
- PostgreSQL 16 for running the API outside Docker.

## Start the local stack

From the repository root:

```powershell
Copy-Item .env.example .env
docker compose up --build
```

The migration service applies all Alembic revisions before the API and deadline worker start. Then open:

- Frontend: <http://localhost:3000>
- API health: <http://localhost:8000/api/v1/health>
- Interactive API docs: <http://localhost:8000/docs>

The Compose PostgreSQL port is bound to localhost. The default database password is only for local development and must be replaced for any shared or deployed environment.

During development, invitation and password-reset API responses include tokens when SMTP is not configured. Configure SMTP using `.env` to send those messages by email.

## Run applications directly

Start PostgreSQL separately, then start the API:

```powershell
Set-Location apps\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload
```

In another terminal, start the frontend:

```powershell
Set-Location apps\frontend
npm ci
npm run dev
```

The API reads `DATABASE_URL`, comma-separated `CORS_ORIGINS`, and the SMTP settings from the environment. See `.env.example` for Compose development values. Never commit a real `.env` file or production credentials.

## Checks

```powershell
Set-Location apps\backend
python -m pytest
```

```powershell
Set-Location apps\frontend
npm run lint
npm run build
```

## Main workflows

- Register and sign in; create an organization or accept an invitation.
- Owners and admins invite people by email with an organization role. New invitees open the invitation link, verify the invited address, and choose their own password; existing users sign in and accept. Invitations are single-use and expire.
- Each user's role belongs to a specific organization membership. Switching workspaces refreshes the role-aware navigation; Owners/Admins manage people and access, Project Managers focus on projects, Members on assigned work, and Viewers get read-only views. API authorization remains authoritative.
- Switch between organizations, create teams, and group existing organization members. Only owners and admins can create, rename, delete, or change team membership; team grouping does not grant project or organization permissions.
- Invite organization members and manage roles and membership.
- Create projects, add project members, and manage tasks on a Kanban board or in list view.
- Assign tasks, set priorities and deadlines, add labels, and collaborate with comments.
- Review task history and in-app notifications, and view organization-scoped dashboard and search results.

Backend tests use an in-memory SQLite database. Run Alembic's offline SQL generation to verify migrations without a running PostgreSQL service:

```powershell
Set-Location apps\backend
alembic upgrade head --sql
```

## Scope and operational notes

The MVP excludes third-party DevOps integrations, CI/CD execution, billing, AI features, and paid cloud provisioning. The deadline worker checks for tasks approaching or past their due dates. For multi-replica production deployment, replace the process-local authentication rate limiter with shared storage and operate a single coordinated deadline worker.
