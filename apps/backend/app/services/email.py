import smtplib
from email.message import EmailMessage
from urllib.parse import quote

from app.core.config import get_settings


def send_message(recipient: str, subject: str, body: str) -> bool:
    settings = get_settings()
    if not settings.smtp_host:
        return False

    message = EmailMessage()
    message["From"] = settings.email_from
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
        if settings.smtp_starttls:
            smtp.starttls()
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password or "")
        smtp.send_message(message)
    return True


def invitation_message(email: str, organization_name: str, token: str) -> str:
    settings = get_settings()
    return (
        f"You have been invited to join {organization_name} on TaskFlow.\n\n"
        f"Accept your invitation: {settings.frontend_base_url}/invitations?token={quote(token)}\n\n"
        "If you were not expecting this invitation, you can ignore this email."
    )


def password_reset_message(token: str) -> str:
    settings = get_settings()
    return (
        "We received a request to reset your TaskFlow password.\n\n"
        f"Reset your password: {settings.frontend_base_url}/reset-password?token={quote(token)}\n\n"
        "If you did not request this, you can ignore this email."
    )
