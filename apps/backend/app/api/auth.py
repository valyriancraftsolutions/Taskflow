from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_session, get_current_user, require_csrf
from app.core.config import get_settings
from app.core.security import hash_password, hash_token, new_token, verify_password
from app.db.models import PasswordResetToken, User, UserSession, utc_now
from app.db.session import get_db
from app.schemas.auth import (
    LoginRequest,
    PasswordChangeRequest,
    PasswordForgotRequest,
    PasswordResetRequest,
    RegisterRequest,
    UserResponse,
)
from app.services.email import password_reset_message, send_message

router = APIRouter(prefix="/auth", tags=["authentication"])


def set_session_cookies(response: Response, session_token: str, csrf_token: str) -> None:
    settings = get_settings()
    max_age = settings.session_ttl_hours * 60 * 60
    response.set_cookie(
        settings.session_cookie_name,
        session_token,
        max_age=max_age,
        httponly=True,
        secure=settings.use_secure_cookies,
        samesite="lax",
        path="/",
    )
    response.set_cookie(
        settings.csrf_cookie_name,
        csrf_token,
        max_age=max_age,
        httponly=False,
        secure=settings.use_secure_cookies,
        samesite="lax",
        path="/",
    )


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> User:
    user = User(
        email=payload.email,
        display_name=payload.display_name,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists") from None
    db.refresh(user)
    return user


@router.post("/login", response_model=UserResponse)
def login(
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    settings = get_settings()
    session_token = new_token()
    csrf_token = new_token()
    session_record = UserSession(
        user_id=user.id,
        token_hash=hash_token(session_token),
        csrf_token_hash=hash_token(csrf_token),
        expires_at=utc_now() + timedelta(hours=settings.session_ttl_hours),
    )
    db.add(session_record)
    db.commit()
    set_session_cookies(response, session_token, csrf_token)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_csrf)])
def logout(
    response: Response,
    session_record: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> Response:
    session_record.revoked_at = utc_now()
    db.commit()
    settings = get_settings()
    response.status_code = status.HTTP_204_NO_CONTENT
    response.delete_cookie(settings.session_cookie_name, path="/", secure=settings.use_secure_cookies, httponly=True, samesite="lax")
    response.delete_cookie(settings.csrf_cookie_name, path="/", secure=settings.use_secure_cookies, httponly=False, samesite="lax")
    return response


@router.post("/password/change", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_csrf)])
def change_password(
    payload: PasswordChangeRequest,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    if not verify_password(payload.current_password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    user.hashed_password = hash_password(payload.new_password)
    db.query(UserSession).filter(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).update(
        {UserSession.revoked_at: utc_now()},
        synchronize_session=False,
    )
    db.commit()
    settings = get_settings()
    response.status_code = status.HTTP_204_NO_CONTENT
    response.delete_cookie(settings.session_cookie_name, path="/", secure=settings.use_secure_cookies, httponly=True, samesite="lax")
    response.delete_cookie(settings.csrf_cookie_name, path="/", secure=settings.use_secure_cookies, httponly=False, samesite="lax")
    return response


@router.post("/password/forgot")
def forgot_password(
    payload: PasswordForgotRequest,
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    settings = get_settings()
    if not settings.smtp_host and settings.app_environment != "development":
        raise HTTPException(status_code=503, detail="Password recovery email is not configured")

    user = db.scalar(select(User).where(User.email == payload.email))
    development_token = None
    if user is not None:
        token = new_token()
        reset = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=utc_now() + timedelta(minutes=30),
        )
        db.add(reset)
        email_sent = send_message(
            user.email,
            "Reset your TaskFlow password",
            password_reset_message(token),
        )
        if not email_sent and settings.app_environment == "development":
            development_token = token
        db.commit()

    return {
        "message": "If an account exists for that email, password reset instructions will be sent.",
        "development_reset_token": development_token,
    }


@router.post("/password/reset", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(
    payload: PasswordResetRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> Response:
    reset = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(payload.token),
            PasswordResetToken.used_at.is_(None),
        )
    )
    if reset is None:
        raise HTTPException(status_code=404, detail="Password reset token is invalid or expired")
    expires_at = reset.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= utc_now():
        raise HTTPException(status_code=404, detail="Password reset token is invalid or expired")

    user = db.get(User, reset.user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Password reset token is invalid or expired")
    user.hashed_password = hash_password(payload.new_password)
    reset.used_at = utc_now()
    db.query(UserSession).filter(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).update(
        {UserSession.revoked_at: utc_now()},
        synchronize_session=False,
    )
    db.commit()
    response.status_code = status.HTTP_204_NO_CONTENT
    return response
