from fastapi import APIRouter

from app.api.auth import router as auth_router
from app.api.comments import router as comments_router
from app.api.dashboard import router as dashboard_router
from app.api.health import router as health_router
from app.api.invitations import router as invitations_router
from app.api.organizations import router as organizations_router
from app.api.projects import router as projects_router
from app.api.notifications import router as notifications_router
from app.api.search import router as search_router
from app.api.tasks import router as tasks_router
from app.api.teams import router as teams_router
from app.api.users import router as users_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(invitations_router)
api_router.include_router(auth_router)
api_router.include_router(users_router)
api_router.include_router(organizations_router)
api_router.include_router(projects_router)
api_router.include_router(tasks_router)
api_router.include_router(teams_router)
api_router.include_router(comments_router)
api_router.include_router(notifications_router)
api_router.include_router(dashboard_router)
api_router.include_router(search_router)
