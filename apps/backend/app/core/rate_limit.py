from collections import defaultdict, deque
from threading import Lock
from time import monotonic

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app.core.config import get_settings


class AuthRateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app) -> None:
        super().__init__(app)
        self._requests: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    async def dispatch(
        self,
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        if (
            request.method == "POST"
            and (
                request.url.path in {
                    "/api/v1/auth/register",
                    "/api/v1/auth/login",
                    "/api/v1/auth/password/forgot",
                    "/api/v1/auth/password/reset",
                }
                or (
                    request.url.path.startswith("/api/v1/invitations/")
                    and request.url.path.endswith("/register")
                )
            )
        ):
            settings = get_settings()
            client_ip = request.client.host if request.client else "unknown"
            bucket_key = f"{client_ip}:{request.url.path}"
            now = monotonic()
            with self._lock:
                requests = self._requests[bucket_key]
                while requests and now - requests[0] >= settings.auth_rate_window_seconds:
                    requests.popleft()
                if len(requests) >= settings.auth_rate_limit:
                    return JSONResponse(
                        status_code=429,
                        content={"detail": "Too many authentication requests"},
                        headers={"Retry-After": str(settings.auth_rate_window_seconds)},
                    )
                requests.append(now)

        return await call_next(request)
