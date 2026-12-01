from datetime import date, datetime
from typing import Literal

from pydantic import Field, field_validator

from app.models import EmployeeType, PayrollEntryStatus
from app.schemas.common import ApiModel


class PayrollEntryCreate(ApiModel):
    employee_id: int
    month: str = Field(min_length=7, max_length=7)
    base_compensation: int = Field(ge=0)
    bonus: int = Field(default=0, ge=0)
    holiday_compensation: int = Field(default=0, ge=0)
    commission_amount: int = 0
    adjustment: int = 0
    currency: str = Field(default="PKR", min_length=3, max_length=3)
    notes: str | None = None

    @field_validator("currency")
    @classmethod
    def uppercase_currency(cls, value: str) -> str:
        return value.upper()


class PayrollEntryUpdate(ApiModel):
    base_compensation: int = Field(ge=0)
    bonus: int = Field(default=0, ge=0)
    holiday_compensation: int = Field(default=0, ge=0)
    commission_amount: int = 0
    adjustment: int = 0
    currency: str = Field(default="PKR", min_length=3, max_length=3)
    notes: str | None = None
    pkr_equivalent: int | None = Field(default=None, gt=0)

    @field_validator("currency")
    @classmethod
    def uppercase_currency(cls, value: str) -> str:
        return value.upper()


class PayrollEntryOut(ApiModel):
    id: int
    employee_id: int
    employee_name: str
    employee_code: str | None = None
    designation_name: str | None = None
    employee_type: EmployeeType | None = None
    month: str
    base_compensation: int
    bonus: int = 0
    holiday_compensation: int = 0
    commission_amount: int
    adjustment: int
    final_amount: int
    currency: str
    status: PayrollEntryStatus
    payment_date: date | None = None
    notes: str | None = None
    bank_account_id: int | None = None
    bank_transaction_id: int | None = None
    pkr_equivalent: int | None = None
    excluded_from_totals: bool = False
    slip_emailed_at: datetime | None = None


class PayrollMarkPaid(ApiModel):
    payment_date: date | None = None
    bank_account_id: int
    pkr_equivalent: int | None = Field(default=None, gt=0)


class PayrollBackfillBankTransaction(ApiModel):
    """Attach a bank transaction to a payroll entry that was already marked PAID
    before bank tracking existed, without re-running the pay workflow."""

    bank_account_id: int
    pkr_equivalent: int | None = Field(default=None, gt=0)


class SalarySlipEmailRequest(ApiModel):
    """Email the selected entries' slips, or every entry in the month when none are selected.

    Already-emailed slips are skipped unless resend is true."""

    month: str = Field(min_length=7, max_length=7)
    entry_ids: list[int] | None = None
    resend: bool = False


class SalarySlipEmailResult(ApiModel):
    entry_id: int
    employee_name: str
    recipient: str
    status: Literal["SENT", "FAILED", "SKIPPED"]
    detail: str | None = None


class SalarySlipEmailOut(ApiModel):
    sent: int
    failed: int
    skipped: int
    results: list[SalarySlipEmailResult]
