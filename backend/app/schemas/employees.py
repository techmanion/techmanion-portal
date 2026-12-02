from datetime import date, datetime
from typing import Literal

from pydantic import EmailStr, Field, field_validator

from app.models import CompensationType, EmployeeStatus, EmployeeType
from app.schemas.common import ApiModel, NamedOption


class SalaryOut(ApiModel):
    id: int
    base_amount: int
    currency: str
    commission_rate: float | None = None
    commission_basis: str | None = None
    effective_date: date
    reason: str
    note: str | None = None


SalaryChangeReason = Literal[
    "ANNUAL_INCREMENT", "PROMOTION", "CONFIRMATION", "ADJUSTMENT", "CORRECTION", "RATE_CHANGE"
]


class EmployeeIdentifierOut(ApiModel):
    code: str
    employee_type: EmployeeType
    issued_at: datetime
    retired_at: datetime | None = None


class EmployeeBase(ApiModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(default="", max_length=80)
    email: EmailStr
    phone: str = Field(default="", max_length=40)
    employee_type: EmployeeType
    status: EmployeeStatus = EmployeeStatus.ACTIVE
    compensation_type: CompensationType = CompensationType.FIXED
    designation_id: int
    joining_date: date


class EmployeeCreate(EmployeeBase):
    base_amount: int = Field(ge=0)
    currency: str = Field(default="PKR", min_length=3, max_length=3)
    commission_rate: float | None = None
    commission_basis: str | None = None

    @field_validator("currency")
    @classmethod
    def uppercase_currency(cls, value: str) -> str:
        return value.upper()


class EmployeeUpdate(EmployeeBase):
    pass


class EmployeeOut(EmployeeBase):
    id: int
    full_name: str
    employee_code: str | None = None
    designation: NamedOption | None = None
    current_salary: SalaryOut | None = None
    salary_history: list[SalaryOut] = Field(default_factory=list)
    identifier_history: list[EmployeeIdentifierOut] = Field(default_factory=list)
    avatar_url: str | None = None
    created_at: datetime


class SalaryCreate(ApiModel):
    base_amount: int = Field(ge=0)
    currency: str = Field(default="PKR", min_length=3, max_length=3)
    commission_rate: float | None = None
    commission_basis: str | None = None
    effective_date: date
    reason: SalaryChangeReason = "RATE_CHANGE"
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def blank_note_is_none(cls, value: str | None) -> str | None:
        return value.strip() or None if value else None


class DocumentOut(ApiModel):
    id: int
    kind: str
    file_name: str
    mime_type: str
    size_bytes: int
    created_at: datetime
