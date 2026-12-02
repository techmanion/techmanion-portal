from contextlib import contextmanager
from email.message import EmailMessage
from uuid import uuid4

import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.services import payroll_emails
from app.services.salary_slip import format_slip_amount, format_slip_month


def test_format_slip_amount_uses_thousands_grouping() -> None:
    assert format_slip_amount(14000000, "PKR") == "140,000.00"
    assert format_slip_amount(1234567890, "PKR") == "12,345,678.90"
    assert format_slip_amount(-500050, "PKR") == "-5,000.50"
    assert format_slip_amount(99900, "PKR") == "999.00"
    assert format_slip_amount(19500000, "USD") == "195,000.00"
    assert format_slip_month("2026-11") == "NOV 2026"


class FakeSmtp:
    def __init__(self) -> None:
        self.sent: list[EmailMessage] = []

    def send_message(self, message: EmailMessage) -> None:
        self.sent.append(message)


@pytest.fixture()
def fake_smtp(monkeypatch: pytest.MonkeyPatch) -> FakeSmtp:
    server = FakeSmtp()

    @contextmanager
    def _connection():
        yield server

    monkeypatch.setattr(payroll_emails, "smtp_connection", _connection)
    monkeypatch.setattr(settings, "email_from", "Techmanion <hello@techmanion.com>")
    return server


def _paid_entry(
    api_client: TestClient, headers: dict[str, str], month: str = "2026-02", *, pay: bool = True
) -> dict:
    tag = uuid4().hex[:8]
    designation = api_client.post(
        "/admin/settings/designations", params={"name": f"Mailer {tag}"}, headers=headers
    ).json()
    employee = api_client.post(
        "/admin/employees",
        json={
            "firstName": "Sana",
            "lastName": "Mail",
            "email": f"sana-{tag}@example.com",
            "phone": "03000000000",
            "employeeType": "EMPLOYEE",
            "status": "ACTIVE",
            "designationId": designation["id"],
            "joiningDate": "2025-01-01",
            "baseAmount": 10000000,
            "currency": "PKR",
        },
        headers=headers,
    ).json()
    account = api_client.post(
        "/admin/finance/bank-accounts",
        json={
            "name": f"Payroll {tag}",
            "bankName": "Test Bank",
            "currency": "PKR",
            "openingBalance": 100000000,
        },
        headers=headers,
    ).json()
    entry = api_client.post(
        "/admin/finance/payroll",
        json={"employeeId": employee["id"], "month": month, "baseCompensation": 10000000, "currency": "PKR"},
        headers=headers,
    ).json()
    if not pay:
        return {**entry, "email": employee["email"]}
    paid = api_client.patch(
        f"/admin/finance/payroll/{entry['id']}/pay",
        json={"bankAccountId": account["id"]},
        headers=headers,
    )
    assert paid.status_code == 200, paid.text
    return {**paid.json(), "email": employee["email"]}


def test_bulk_email_sends_pdf_slips_once_and_marks_entries(
    api_client: TestClient, executive_headers: dict[str, str], fake_smtp: FakeSmtp
) -> None:
    entry = _paid_entry(api_client, executive_headers)

    first = api_client.post(
        "/admin/finance/payroll/email-slips", json={"month": "2026-02"}, headers=executive_headers
    )
    assert first.status_code == 200, first.text
    result = next(row for row in first.json()["results"] if row["entryId"] == entry["id"])
    assert result["status"] == "SENT"

    message = next(m for m in fake_smtp.sent if m["To"] == entry["email"])
    assert message["Subject"] == "Your salary slip for February 2026"
    attachment = next(message.iter_attachments())
    assert attachment.get_content_type() == "application/pdf"
    assert attachment.get_content().startswith(b"%PDF")

    listed = api_client.get(
        "/admin/finance/payroll", params={"month": "2026-02"}, headers=executive_headers
    ).json()
    assert next(row for row in listed if row["id"] == entry["id"])["slipEmailedAt"]

    second = api_client.post(
        "/admin/finance/payroll/email-slips", json={"month": "2026-02"}, headers=executive_headers
    ).json()
    repeat = next(row for row in second["results"] if row["entryId"] == entry["id"])
    assert (repeat["status"], repeat["detail"]) == ("SKIPPED", "Already emailed")


def test_single_slip_email_sends_even_when_unpaid(
    api_client: TestClient, executive_headers: dict[str, str], fake_smtp: FakeSmtp
) -> None:
    entry = _paid_entry(api_client, executive_headers, month="2026-03", pay=False)
    assert entry["status"] == "PENDING"
    response = api_client.post(
        f"/admin/finance/payroll/{entry['id']}/email-slip", headers=executive_headers
    )
    assert response.status_code == 200
    assert response.json()["sent"] == 1


def test_email_slips_reports_missing_configuration(
    api_client: TestClient, executive_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    _paid_entry(api_client, executive_headers, month="2026-04")
    monkeypatch.setattr(settings, "smtp_host", "")
    response = api_client.post(
        "/admin/finance/payroll/email-slips", json={"month": "2026-04"}, headers=executive_headers
    )
    assert response.status_code == 503


def test_bulk_email_only_sends_selected_entries(
    api_client: TestClient, executive_headers: dict[str, str], fake_smtp: FakeSmtp
) -> None:
    chosen = _paid_entry(api_client, executive_headers, month="2026-05", pay=False)
    other = _paid_entry(api_client, executive_headers, month="2026-05", pay=False)
    response = api_client.post(
        "/admin/finance/payroll/email-slips",
        json={"month": "2026-05", "entryIds": [chosen["id"]], "resend": True},
        headers=executive_headers,
    )
    assert response.status_code == 200, response.text
    assert [row["entryId"] for row in response.json()["results"]] == [chosen["id"]]
    assert [m["To"] for m in fake_smtp.sent] == [chosen["email"]]
    assert other["email"] not in [m["To"] for m in fake_smtp.sent]


def test_download_slips_returns_pdf_for_one_and_zip_for_many(
    api_client: TestClient, executive_headers: dict[str, str]
) -> None:
    first = _paid_entry(api_client, executive_headers, month="2026-06", pay=False)
    second = _paid_entry(api_client, executive_headers, month="2026-06")

    single = api_client.get(
        "/admin/finance/payroll/slips/download", params={"ids": [first["id"]]}, headers=executive_headers
    )
    assert single.status_code == 200, single.text
    assert single.headers["content-type"] == "application/pdf"
    assert single.content.startswith(b"%PDF")

    bundle = api_client.get(
        "/admin/finance/payroll/slips/download",
        params={"ids": [first["id"], second["id"]]},
        headers=executive_headers,
    )
    assert bundle.status_code == 200, bundle.text
    assert bundle.headers["content-type"] == "application/zip"
    assert 'filename="Salary-Slips-2026-06.zip"' in bundle.headers["content-disposition"]
    names = zipfile.ZipFile(io.BytesIO(bundle.content)).namelist()
    # Both test employees are "Sana Mail", so the second file gets its entry id appended.
    assert sorted(names) == sorted(
        ["Salary-Slip-Sana-Mail-2026-06.pdf", f"Salary-Slip-Sana-Mail-2026-06-{second['id']}.pdf"]
    )

    missing = api_client.get(
        "/admin/finance/payroll/slips/download", params={"ids": [999999]}, headers=executive_headers
    )
    assert missing.status_code == 404
