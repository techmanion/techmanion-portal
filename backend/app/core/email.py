"""Outgoing email over SMTP. Works with Google Workspace (smtp.gmail.com:587 + app password)."""

import smtplib
import ssl
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from email.message import EmailMessage

from fastapi import HTTPException

from app.config import settings


@dataclass
class Attachment:
    filename: str
    content: bytes
    maintype: str = "application"
    subtype: str = "pdf"


@dataclass
class OutgoingEmail:
    to: str
    subject: str
    text: str
    html: str | None = None
    attachments: list[Attachment] = field(default_factory=list)


def build_message(email: OutgoingEmail) -> EmailMessage:
    message = EmailMessage()
    message["From"] = settings.email_from
    message["To"] = email.to
    message["Subject"] = email.subject
    if settings.email_reply_to:
        message["Reply-To"] = settings.email_reply_to
    message.set_content(email.text)
    if email.html:
        message.add_alternative(email.html, subtype="html")
    for attachment in email.attachments:
        message.add_attachment(
            attachment.content,
            maintype=attachment.maintype,
            subtype=attachment.subtype,
            filename=attachment.filename,
        )
    return message


def require_email_configured() -> None:
    if not settings.email_enabled:
        raise HTTPException(
            status_code=503,
            detail="Email isn't set up yet. Add the SMTP settings to the backend .env file.",
        )


@contextmanager
def smtp_connection() -> Iterator[smtplib.SMTP]:
    """One authenticated connection, reused for every message in a bulk send."""
    require_email_configured()
    context = ssl.create_default_context()
    if settings.smtp_port == 465:
        server: smtplib.SMTP = smtplib.SMTP_SSL(
            settings.smtp_host, settings.smtp_port, context=context, timeout=30
        )
    else:
        server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=30)
        server.starttls(context=context)
    try:
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password)
        yield server
    finally:
        try:
            server.quit()
        except smtplib.SMTPException:
            pass
