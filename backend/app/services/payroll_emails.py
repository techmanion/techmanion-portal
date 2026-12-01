import smtplib
from dataclasses import dataclass
from datetime import datetime
from html import escape

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.email import Attachment, OutgoingEmail, build_message, smtp_connection
from app.models import (
    CompanyProfile,
    EmailKind,
    EmailLog,
    EmailStatus,
    PayrollEntry,
    User,
)
from app.services.activity import log_activity
from app.services.salary_slip import render_salary_slip_pdf, slip_filename, slip_month_name

PAYROLL_ENTITY = "PayrollEntry"


@dataclass
class SlipEmailResult:
    entry_id: int
    employee_name: str
    recipient: str
    status: str  # SENT, FAILED or SKIPPED
    detail: str | None = None


def slip_emailed_at(db: Session, entry_ids: list[int]) -> dict[int, datetime]:
    """When each payroll entry's slip was last emailed successfully."""
    if not entry_ids:
        return {}
    rows = db.execute(
        select(EmailLog.entity_id, func.max(EmailLog.created_at))
        .where(
            EmailLog.kind == EmailKind.SALARY_SLIP,
            EmailLog.status == EmailStatus.SENT,
            EmailLog.entity_id.in_(entry_ids),
        )
        .group_by(EmailLog.entity_id)
    ).all()
    return {entry_id: sent_at for entry_id, sent_at in rows}


def build_slip_email(entry: PayrollEntry, company: CompanyProfile | None) -> OutgoingEmail:
    company_name = (company and company.name) or "Techmanion"
    month_name = slip_month_name(entry.month)
    first_name = entry.employee.first_name
    text = (
        f"Hi {first_name},\n\n"
        f"Please find attached your salary slip for {month_name}.\n\n"
        "If anything looks wrong, just reply to this email.\n\n"
        f"Regards,\n{company_name}\n"
    )
    html = (
        f"<p>Hi {escape(first_name)},</p>"
        f"<p>Please find attached your salary slip for <strong>{escape(month_name)}</strong>.</p>"
        "<p>If anything looks wrong, just reply to this email.</p>"
        f"<p>Regards,<br>{escape(company_name)}</p>"
    )
    pdf = render_salary_slip_pdf(entry, company)
    return OutgoingEmail(
        to=entry.employee.email,
        subject=f"Your salary slip for {month_name}",
        text=text,
        html=html,
        attachments=[Attachment(slip_filename(entry), pdf)],
    )


def send_salary_slips(
    db: Session, entries: list[PayrollEntry], actor: User | None = None, resend: bool = False
) -> list[SlipEmailResult]:
    """Email each entry's slip over one SMTP connection, logging every attempt.

    Entries already emailed are skipped unless resend is true."""
    already_sent = slip_emailed_at(db, [entry.id for entry in entries])
    company = db.get(CompanyProfile, 1)
    results: list[SlipEmailResult] = []
    to_send: list[PayrollEntry] = []
    for entry in entries:
        name, recipient = entry.employee.full_name, entry.employee.email
        if entry.id in already_sent and not resend:
            results.append(SlipEmailResult(entry.id, name, recipient, "SKIPPED", "Already emailed"))
        else:
            to_send.append(entry)
    if not to_send:
        return results

    try:
        with smtp_connection() as server:
            for entry in to_send:
                results.append(_send_one(db, server, entry, company, actor))
    except (smtplib.SMTPException, OSError) as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Couldn't connect to the email server: {exc}",
        ) from exc
    return results


def _send_one(
    db: Session,
    server: smtplib.SMTP,
    entry: PayrollEntry,
    company: CompanyProfile | None,
    actor: User | None,
) -> SlipEmailResult:
    email = build_slip_email(entry, company)
    error: str | None = None
    try:
        server.send_message(build_message(email))
    except smtplib.SMTPRecipientsRefused as exc:
        error = f"Recipient refused: {exc.recipients}"
    except smtplib.SMTPResponseException as exc:
        error = f"{exc.smtp_code} {exc.smtp_error!r}"
    status = EmailStatus.FAILED if error else EmailStatus.SENT
    db.add(
        EmailLog(
            kind=EmailKind.SALARY_SLIP,
            entity_type=PAYROLL_ENTITY,
            entity_id=entry.id,
            recipient=email.to,
            subject=email.subject,
            status=status,
            error=error,
            sent_by_user_id=actor.id if actor else None,
        )
    )
    if not error:
        log_activity(
            db,
            PAYROLL_ENTITY,
            entry.id,
            "EMAIL",
            f"Emailed {entry.month} salary slip to {entry.employee.full_name}",
            performed_by_user_id=actor.id if actor else None,
        )
    # Commit per email so a crash mid-batch never loses the record of what went out.
    db.commit()
    return SlipEmailResult(entry.id, entry.employee.full_name, email.to, status.value, error)
