from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Employee, PayrollEntry


def get_payroll_entry_detailed(db: Session, entry_id: int) -> PayrollEntry | None:
    """Load a payroll entry with its employee relation for serialization."""
    statement = (
        select(PayrollEntry)
        .where(PayrollEntry.id == entry_id)
        .options(
            selectinload(PayrollEntry.employee),
            selectinload(PayrollEntry.bank_transaction),
        )
    )
    return db.scalar(statement)


def list_payroll_entries_by_ids(db: Session, entry_ids: list[int]) -> list[PayrollEntry]:
    """Entries with everything a salary slip needs, ordered by employee name."""
    statement = (
        select(PayrollEntry)
        .join(PayrollEntry.employee)
        .where(PayrollEntry.id.in_(entry_ids))
        .options(
            selectinload(PayrollEntry.employee).selectinload(Employee.designation),
            selectinload(PayrollEntry.employee).selectinload(Employee.identifiers),
        )
        .order_by(Employee.first_name, Employee.last_name, PayrollEntry.month, PayrollEntry.id)
    )
    return list(db.scalars(statement).all())
