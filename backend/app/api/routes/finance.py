import io
import zipfile
from datetime import datetime

from fastapi import APIRouter, HTTPException, Query, Response, status

from app.api.dependencies import CurrentUser, DbSession
from app.core.errors import get_or_404
from app.models import BankAccount, BankTransaction, CompanyProfile, Employee, Expense, MiscIncome, PayrollEntry
from app.repositories.finance import (
    get_bank_account_detailed,
    list_bank_accounts,
    list_expenses,
    list_misc_incomes,
    list_payroll_entries_detailed,
    list_project_payment_rows,
)
from app.repositories.payroll import get_payroll_entry_detailed, list_payroll_entries_by_ids
from app.schemas import (
    BankAccountCreate,
    BankAccountOut,
    BankAccountUpdate,
    BankTransactionCreate,
    BankTransactionOut,
    BankTransferCreate,
    BankTransferOut,
    ExpenseCreate,
    ExpenseOut,
    ExpenseUpdate,
    FinanceOverviewOut,
    IncomeOut,
    MiscIncomeCreate,
    MiscIncomeOut,
    MiscIncomeUpdate,
    PayrollBackfillBankTransaction,
    PayrollEntryCreate,
    PayrollEntryOut,
    PayrollEntryUpdate,
    PayrollMarkPaid,
    SalarySlipEmailOut,
    SalarySlipEmailRequest,
    SalarySlipEmailResult,
)
from app.services import (
    add_bank_credit as add_bank_credit_service,
    add_bank_debit as add_bank_debit_service,
    backfill_payroll_bank_transaction as backfill_payroll_bank_transaction_service,
    bank_account_balance,
    build_finance_overview,
    create_bank_account as create_bank_account_service,
    create_bank_transfer as create_bank_transfer_service,
    create_expense as create_expense_service,
    create_misc_income as create_misc_income_service,
    create_payroll_entry as create_payroll_entry_service,
    delete_expense as delete_expense_service,
    delete_misc_income as delete_misc_income_service,
    delete_payroll_entry as delete_payroll_entry_service,
    generate_payroll_for_month,
    mark_payroll_paid as mark_payroll_paid_service,
    payroll_period_end,
    send_salary_slips,
    slip_emailed_at,
    update_bank_account as update_bank_account_service,
    update_expense as update_expense_service,
    update_misc_income as update_misc_income_service,
    update_payroll_entry as update_payroll_entry_service,
)

from app.services.salary_slip import render_salary_slip_pdf, slip_filename

router = APIRouter(prefix="/finance", tags=["finance"])


def is_excluded_from_totals(transaction: BankTransaction | None) -> bool:
    return transaction is not None and transaction.bank_account.exclude_from_totals


def serialize_bank_transaction(transaction: BankTransaction) -> BankTransactionOut:
    return BankTransactionOut(
        id=transaction.id,
        bank_account_id=transaction.bank_account_id,
        transaction_type=transaction.transaction_type,
        is_transfer=transaction.is_transfer,
        date=transaction.transaction_date,
        amount=transaction.amount,
        pkr_equivalent=transaction.pkr_equivalent,
        description=transaction.description,
        notes=transaction.notes,
        transfer_id=transaction.transfer_id,
        counterparty_account_id=transaction.counterparty_account_id,
        counterparty_account_name=(
            transaction.counterparty_account.name if transaction.counterparty_account else None
        ),
        source=transaction.source,
        is_reconciled=transaction.is_reconciled,
    )


def serialize_bank_account(account: BankAccount) -> BankAccountOut:
    return BankAccountOut(
        id=account.id,
        name=account.name,
        bank_name=account.bank_name,
        currency=account.currency,
        opening_balance=account.opening_balance,
        opening_balance_pkr=account.opening_balance_pkr,
        is_active=account.is_active,
        exclude_from_totals=account.exclude_from_totals,
        account_identifier=account.account_identifier,
        notes=account.notes,
        balance=bank_account_balance(account),
        transactions=[serialize_bank_transaction(row) for row in account.transactions],
    )


def serialize_payroll_entry(
    entry: PayrollEntry, emailed_at: datetime | None = None
) -> PayrollEntryOut:
    identifier = entry.employee.current_identifier
    return PayrollEntryOut(
        id=entry.id,
        employee_id=entry.employee_id,
        employee_name=entry.employee.full_name,
        employee_code=identifier.code if identifier else None,
        designation_name=entry.employee.designation.name,
        employee_type=entry.employee.employee_type,
        month=entry.month,
        base_compensation=entry.base_compensation,
        bonus=entry.bonus,
        holiday_compensation=entry.holiday_compensation,
        commission_amount=entry.commission_amount,
        adjustment=entry.adjustment,
        final_amount=entry.final_amount,
        currency=entry.currency,
        status=entry.status,
        payment_date=entry.payment_date,
        notes=entry.notes,
        bank_account_id=entry.bank_transaction.bank_account_id if entry.bank_transaction else None,
        bank_transaction_id=entry.bank_transaction_id,
        pkr_equivalent=entry.bank_transaction.pkr_equivalent if entry.bank_transaction else None,
        excluded_from_totals=is_excluded_from_totals(entry.bank_transaction),
        slip_emailed_at=emailed_at,
    )


def serialize_payroll_entries(db: DbSession, entries: list[PayrollEntry]) -> list[PayrollEntryOut]:
    emailed = slip_emailed_at(db, [entry.id for entry in entries])
    return [serialize_payroll_entry(entry, emailed.get(entry.id)) for entry in entries]


def slip_email_summary(results) -> SalarySlipEmailOut:
    rows = [SalarySlipEmailResult.model_validate(result, from_attributes=True) for result in results]
    return SalarySlipEmailOut(
        sent=sum(row.status == "SENT" for row in rows),
        failed=sum(row.status == "FAILED" for row in rows),
        skipped=sum(row.status == "SKIPPED" for row in rows),
        results=rows,
    )


def serialize_expense(expense: Expense) -> ExpenseOut:
    return ExpenseOut(
        id=expense.id,
        title=expense.title,
        category=expense.category,
        label=expense.label,
        amount=expense.amount,
        currency=expense.currency,
        expense_type=expense.expense_type,
        frequency=expense.frequency,
        date=expense.expense_date,
        notes=expense.notes,
        bank_account_id=expense.bank_transaction.bank_account_id if expense.bank_transaction else None,
        bank_transaction_id=expense.bank_transaction_id,
        excluded_from_totals=is_excluded_from_totals(expense.bank_transaction),
    )


def serialize_misc_income(misc_income: MiscIncome) -> MiscIncomeOut:
    return MiscIncomeOut(
        id=misc_income.id,
        title=misc_income.title,
        amount=misc_income.amount,
        currency=misc_income.currency,
        date=misc_income.income_date,
        notes=misc_income.notes,
        bank_account_id=(
            misc_income.bank_transaction.bank_account_id if misc_income.bank_transaction else None
        ),
        bank_transaction_id=misc_income.bank_transaction_id,
        excluded_from_totals=is_excluded_from_totals(misc_income.bank_transaction),
    )


@router.get("/overview", response_model=FinanceOverviewOut)
def get_finance_overview(
    db: DbSession,
    _: CurrentUser,
    month: str | None = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
) -> FinanceOverviewOut:
    return build_finance_overview(db, month)


@router.get("/income", response_model=list[IncomeOut])
def list_income(db: DbSession, _: CurrentUser) -> list[IncomeOut]:
    return [
        IncomeOut(
            id=payment.id,
            date=payment.payment_date,
            project_id=project.id,
            project_name=project.name,
            client_name=project.client_name,
            amount=payment.amount,
            currency=project.currency.value,
            payment_method=payment.method,
            reference=payment.reference,
            notes=payment.notes,
            excluded_from_totals=is_excluded_from_totals(payment.bank_transaction),
        )
        for payment, project in list_project_payment_rows(db)
    ]


@router.get("/misc-income", response_model=list[MiscIncomeOut])
def get_misc_incomes(db: DbSession, _: CurrentUser) -> list[MiscIncomeOut]:
    return [serialize_misc_income(misc_income) for misc_income in list_misc_incomes(db)]


@router.post("/misc-income", response_model=MiscIncomeOut, status_code=status.HTTP_201_CREATED)
def create_misc_income(payload: MiscIncomeCreate, db: DbSession, user: CurrentUser) -> MiscIncomeOut:
    account = get_or_404(db, BankAccount, payload.bank_account_id, "Bank account was not found.")
    return serialize_misc_income(create_misc_income_service(db, payload, account, user))


@router.put("/misc-income/{misc_income_id}", response_model=MiscIncomeOut)
def update_misc_income(
    misc_income_id: int, payload: MiscIncomeUpdate, db: DbSession, user: CurrentUser
) -> MiscIncomeOut:
    misc_income = get_or_404(db, MiscIncome, misc_income_id, "Misc income was not found.")
    account = get_or_404(db, BankAccount, payload.bank_account_id, "Bank account was not found.")
    return serialize_misc_income(update_misc_income_service(db, misc_income, payload, account, user))


@router.delete("/misc-income/{misc_income_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_misc_income(misc_income_id: int, db: DbSession, user: CurrentUser) -> None:
    misc_income = get_or_404(db, MiscIncome, misc_income_id, "Misc income was not found.")
    delete_misc_income_service(db, misc_income, user)


@router.get("/expenses", response_model=list[ExpenseOut])
def get_expenses(db: DbSession, _: CurrentUser) -> list[ExpenseOut]:
    return [serialize_expense(expense) for expense in list_expenses(db)]


@router.post("/expenses", response_model=ExpenseOut, status_code=status.HTTP_201_CREATED)
def create_expense(payload: ExpenseCreate, db: DbSession, user: CurrentUser) -> ExpenseOut:
    account = get_or_404(db, BankAccount, payload.bank_account_id, "Bank account was not found.")
    return serialize_expense(create_expense_service(db, payload, account, user))


@router.put("/expenses/{expense_id}", response_model=ExpenseOut)
def update_expense(
    expense_id: int, payload: ExpenseUpdate, db: DbSession, user: CurrentUser
) -> ExpenseOut:
    expense = get_or_404(db, Expense, expense_id, "Expense was not found.")
    account = get_or_404(db, BankAccount, payload.bank_account_id, "Bank account was not found.")
    return serialize_expense(update_expense_service(db, expense, payload, account, user))


@router.delete("/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(expense_id: int, db: DbSession, user: CurrentUser) -> None:
    expense = get_or_404(db, Expense, expense_id, "Expense was not found.")
    delete_expense_service(db, expense, user)


@router.get("/payroll", response_model=list[PayrollEntryOut])
def list_payroll(
    db: DbSession, _: CurrentUser, month: str | None = None
) -> list[PayrollEntryOut]:
    return serialize_payroll_entries(db, list_payroll_entries_detailed(db, month))


@router.post("/payroll", response_model=PayrollEntryOut, status_code=status.HTTP_201_CREATED)
def create_payroll_entry(
    payload: PayrollEntryCreate, db: DbSession, user: CurrentUser
) -> PayrollEntryOut:
    employee = get_or_404(db, Employee, payload.employee_id, "Employee was not found.")
    entry = create_payroll_entry_service(db, payload, employee, user)
    return serialize_payroll_entry(get_payroll_entry_detailed(db, entry.id))


@router.post("/payroll/generate", response_model=list[PayrollEntryOut])
def generate_payroll(month: str, db: DbSession, user: CurrentUser) -> list[PayrollEntryOut]:
    generate_payroll_for_month(db, month, user)
    return serialize_payroll_entries(db, list_payroll_entries_detailed(db, month))


@router.post("/payroll/email-slips", response_model=SalarySlipEmailOut)
def email_salary_slips(
    payload: SalarySlipEmailRequest, db: DbSession, user: CurrentUser
) -> SalarySlipEmailOut:
    payroll_period_end(payload.month)
    entries = list_payroll_entries_detailed(db, payload.month)
    if payload.entry_ids is not None:
        wanted = set(payload.entry_ids)
        entries = [entry for entry in entries if entry.id in wanted]
        if len(entries) != len(wanted):
            raise HTTPException(status_code=404, detail="Some selected payroll entries were not found.")
    return slip_email_summary(send_salary_slips(db, entries, user, resend=payload.resend))


@router.get("/payroll/slips/download")
def download_salary_slips(
    db: DbSession, _: CurrentUser, ids: list[int] = Query(min_length=1, max_length=500)
) -> Response:
    """One slip downloads as a PDF; several come back as a zip of PDFs."""
    entries = list_payroll_entries_by_ids(db, ids)
    if len(entries) != len(set(ids)):
        raise HTTPException(status_code=404, detail="Some selected payroll entries were not found.")
    company = db.get(CompanyProfile, 1)
    if len(entries) == 1:
        entry = entries[0]
        return Response(
            render_salary_slip_pdf(entry, company),
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{slip_filename(entry)}"'},
        )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        used: set[str] = set()
        for entry in entries:
            filename = slip_filename(entry)
            if filename in used:  # two employees with the same name
                filename = filename.replace(".pdf", f"-{entry.id}.pdf")
            used.add(filename)
            archive.writestr(filename, render_salary_slip_pdf(entry, company))
    months = sorted({entry.month for entry in entries})
    name = f"Salary-Slips-{months[0]}.zip" if len(months) == 1 else "Salary-Slips.zip"
    return Response(
        buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.post("/payroll/{entry_id}/email-slip", response_model=SalarySlipEmailOut)
def email_salary_slip(entry_id: int, db: DbSession, user: CurrentUser) -> SalarySlipEmailOut:
    entry = get_payroll_entry_detailed(db, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Payroll entry was not found.")
    return slip_email_summary(send_salary_slips(db, [entry], user, resend=True))


@router.put("/payroll/{entry_id}", response_model=PayrollEntryOut)
def update_payroll_entry(
    entry_id: int, payload: PayrollEntryUpdate, db: DbSession, user: CurrentUser
) -> PayrollEntryOut:
    entry = get_payroll_entry_detailed(db, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Payroll entry was not found.")
    return serialize_payroll_entry(update_payroll_entry_service(db, entry, payload, user))


@router.delete("/payroll/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_payroll_entry(entry_id: int, db: DbSession, user: CurrentUser) -> None:
    entry = get_or_404(db, PayrollEntry, entry_id, "Payroll entry was not found.")
    delete_payroll_entry_service(db, entry, user)


@router.patch("/payroll/{entry_id}/pay", response_model=PayrollEntryOut)
def mark_payroll_paid(
    entry_id: int, payload: PayrollMarkPaid, db: DbSession, user: CurrentUser
) -> PayrollEntryOut:
    entry = get_payroll_entry_detailed(db, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Payroll entry was not found.")
    account = get_or_404(db, BankAccount, payload.bank_account_id, "Bank account was not found.")
    return serialize_payroll_entry(mark_payroll_paid_service(db, entry, payload, account, user))


@router.patch("/payroll/{entry_id}/backfill-bank", response_model=PayrollEntryOut)
def backfill_payroll_bank_transaction(
    entry_id: int, payload: PayrollBackfillBankTransaction, db: DbSession, user: CurrentUser
) -> PayrollEntryOut:
    entry = get_payroll_entry_detailed(db, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Payroll entry was not found.")
    account = get_or_404(db, BankAccount, payload.bank_account_id, "Bank account was not found.")
    return serialize_payroll_entry(
        backfill_payroll_bank_transaction_service(db, entry, payload, account, user)
    )


@router.get("/bank-accounts", response_model=list[BankAccountOut])
def list_bank_accounts_route(db: DbSession, _: CurrentUser) -> list[BankAccountOut]:
    return [serialize_bank_account(row) for row in list_bank_accounts(db)]


@router.post(
    "/bank-accounts", response_model=BankAccountOut, status_code=status.HTTP_201_CREATED
)
def create_bank_account(
    payload: BankAccountCreate, db: DbSession, user: CurrentUser
) -> BankAccountOut:
    account = create_bank_account_service(db, payload, user)
    return serialize_bank_account(get_bank_account_detailed(db, account.id))


@router.get("/bank-accounts/{account_id}", response_model=BankAccountOut)
def get_bank_account(account_id: int, db: DbSession, _: CurrentUser) -> BankAccountOut:
    account = get_bank_account_detailed(db, account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Bank account was not found.")
    return serialize_bank_account(account)


@router.put("/bank-accounts/{account_id}", response_model=BankAccountOut)
def update_bank_account(
    account_id: int, payload: BankAccountUpdate, db: DbSession, user: CurrentUser
) -> BankAccountOut:
    account = get_or_404(db, BankAccount, account_id, "Bank account was not found.")
    update_bank_account_service(db, account, payload, user)
    return serialize_bank_account(get_bank_account_detailed(db, account_id))


@router.post(
    "/bank-accounts/{account_id}/credit",
    response_model=BankAccountOut,
    status_code=status.HTTP_201_CREATED,
)
def add_bank_credit(
    account_id: int, payload: BankTransactionCreate, db: DbSession, user: CurrentUser
) -> BankAccountOut:
    account = get_or_404(db, BankAccount, account_id, "Bank account was not found.")
    add_bank_credit_service(db, account, payload, user)
    return serialize_bank_account(get_bank_account_detailed(db, account_id))


@router.post(
    "/bank-accounts/{account_id}/debit",
    response_model=BankAccountOut,
    status_code=status.HTTP_201_CREATED,
)
def add_bank_debit(
    account_id: int, payload: BankTransactionCreate, db: DbSession, user: CurrentUser
) -> BankAccountOut:
    account = get_or_404(db, BankAccount, account_id, "Bank account was not found.")
    add_bank_debit_service(db, account, payload, user)
    return serialize_bank_account(get_bank_account_detailed(db, account_id))


@router.post(
    "/bank-transfers", response_model=BankTransferOut, status_code=status.HTTP_201_CREATED
)
def create_bank_transfer(
    payload: BankTransferCreate, db: DbSession, user: CurrentUser
) -> BankTransferOut:
    source = get_or_404(
        db, BankAccount, payload.source_account_id, "Source account was not found."
    )
    destination = get_or_404(
        db, BankAccount, payload.destination_account_id, "Destination account was not found."
    )
    create_bank_transfer_service(db, source, destination, payload, user)
    return BankTransferOut(
        source_account=serialize_bank_account(get_bank_account_detailed(db, source.id)),
        destination_account=serialize_bank_account(
            get_bank_account_detailed(db, destination.id)
        ),
    )
