"""Server-side salary slip: the same layout as the portal's printable slip, as a PDF."""

from dataclasses import dataclass
from datetime import date

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from app.models import CompanyProfile, EmployeeType, PayrollEntry

DEFAULT_ADDRESS = "1-A1, Commercial Zone Block A1 Valencia, Lahore, 54000"
DEFAULT_WEBSITE = "www.techmanion.com"
EMPLOYEE_TYPE_LABELS = {
    EmployeeType.EXECUTIVE: "Core Member",
    EmployeeType.EMPLOYEE: "Permanent",
    EmployeeType.CONTRACTOR: "Contractor",
    EmployeeType.INTERN: "Intern",
}


@dataclass
class SlipRow:
    label: str
    amount: int


@dataclass
class SalarySlipData:
    earnings: list[SlipRow]
    total_earnings: int
    total_deductions: int
    net_salary: int


def build_salary_slip(entry: PayrollEntry) -> SalarySlipData:
    """Mirrors buildSalarySlip in the frontend (frontend/src/lib/salarySlip.ts)."""
    earnings = [
        SlipRow("Basic Salary", entry.base_compensation),
        SlipRow("Bonus", entry.bonus),
        SlipRow("Holiday Work Compensation", entry.holiday_compensation),
    ]
    if entry.commission_amount:
        earnings.append(SlipRow("Commission", entry.commission_amount))
    if entry.adjustment > 0:
        earnings.append(SlipRow("Adjustment", entry.adjustment))
    return SalarySlipData(
        earnings=earnings,
        total_earnings=sum(row.amount for row in earnings),
        total_deductions=-entry.adjustment if entry.adjustment < 0 else 0,
        net_salary=entry.final_amount,
    )


def format_slip_amount(amount: int, currency: str) -> str:
    """PKR uses lakh grouping (1,95,000.00); other currencies use thousands."""
    sign = "-" if amount < 0 else ""
    whole, cents = divmod(abs(amount), 100)
    digits = str(whole)
    if currency == "PKR" and len(digits) > 3:
        head, tail = digits[:-3], digits[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        grouped = ",".join([*groups, tail])
    else:
        grouped = f"{whole:,}"
    return f"{sign}{grouped}.{cents:02d}"


def format_slip_month(month: str) -> str:
    year, month_number = (int(part) for part in month.split("-"))
    return date(year, month_number, 1).strftime("%b %Y").upper()


def slip_month_name(month: str) -> str:
    year, month_number = (int(part) for part in month.split("-"))
    return date(year, month_number, 1).strftime("%B %Y")


def slip_filename(entry: PayrollEntry) -> str:
    name = "".join(ch if ch.isalnum() else "-" for ch in entry.employee.full_name).strip("-")
    return f"Salary-Slip-{name}-{entry.month}.pdf"


def _latin1(text: str) -> str:
    # The built-in PDF fonts only cover Latin-1.
    return text.replace("—", "-").encode("latin-1", "replace").decode("latin-1")


def render_salary_slip_pdf(entry: PayrollEntry, company: CompanyProfile | None) -> bytes:
    slip = build_salary_slip(entry)
    identifier = entry.employee.current_identifier
    details = [
        ("Employee Name", entry.employee.full_name),
        ("Designation", entry.employee.designation.name if entry.employee.designation else "-"),
        ("Employee ID", identifier.code if identifier else "-"),
        ("Employment Type", EMPLOYEE_TYPE_LABELS.get(entry.employee.employee_type, "-")),
    ]

    pdf = FPDF(format="A4", unit="pt")
    pdf.set_margins(45, 38, 45)
    pdf.set_auto_page_break(False)
    pdf.add_page()
    width = pdf.w - pdf.l_margin - pdf.r_margin
    label_width = width * 0.382
    row_height = 28
    pdf.set_draw_color(217, 217, 217)

    # Logo mark and wordmark
    x, y = pdf.l_margin, 38
    pdf.set_fill_color(0, 0, 0)
    pdf.rect(x, y, 45, 45, style="F")
    pdf.set_fill_color(114, 255, 19)
    pdf.rect(x + 11.25, y + 12.75, 22.5, 3.75, style="F")
    pdf.rect(x + 20.6, y + 16.5, 3.75, 15.75, style="F")
    pdf.set_text_color(0, 0, 0)
    pdf.set_xy(x + 57, y + 6)
    pdf.set_font("Helvetica", "B", 20)
    pdf.cell(0, 20, "TECHMANION", new_x=XPos.LEFT, new_y=YPos.NEXT)
    pdf.set_font("Helvetica", "", 10.5)
    pdf.cell(0, 14, "YOUR TECH COMPANION")

    pdf.set_xy(pdf.l_margin, y + 75)
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(width, 20, f"SALARY SLIP ({format_slip_month(entry.month)})", align="C")

    def row(label: str, value: str, *, bold_label: bool = True, bold_value: bool = False, fill: tuple[int, int, int] | None = None) -> None:
        if fill:
            pdf.set_fill_color(*fill)
        pdf.set_font("Helvetica", "B" if bold_label else "", 12)
        pdf.cell(label_width, row_height, _latin1(f"  {label}"), border=1, fill=bool(fill), new_x=XPos.RIGHT, new_y=YPos.TOP)
        pdf.set_font("Helvetica", "B" if bold_value else "", 12)
        pdf.cell(width - label_width, row_height, _latin1(f"  {value}"), border=1, fill=bool(fill), new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    pdf.set_y(y + 130)
    for label, value in details:
        row(label, value)

    pdf.ln(22)
    row("Salary Type", "Amount", bold_value=True, fill=(236, 236, 234))
    for earning in slip.earnings:
        row(earning.label, format_slip_amount(earning.amount, entry.currency), bold_label=False)

    pdf.ln(14)
    row("Total Earnings", format_slip_amount(slip.total_earnings, entry.currency), bold_label=False)
    row("Total Deductions", format_slip_amount(slip.total_deductions, entry.currency), bold_label=False)
    row(
        "Total Net Salary",
        f"{entry.currency} {format_slip_amount(slip.net_salary, entry.currency)}",
        bold_value=True,
        fill=(240, 240, 240),
    )

    pdf.ln(12)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(width, 14, "This is a system generated Pay Statement and does not require any signature")

    pdf.set_y(pdf.get_y() + 80)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(width, 16, "OFFICE ADDRESS", align="R", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Helvetica", "", 10.5)
    pdf.cell(width, 15, _latin1((company and company.address) or DEFAULT_ADDRESS), align="R", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.cell(width, 15, _latin1((company and company.website) or DEFAULT_WEBSITE), align="R")

    pdf.set_title(_latin1(f"Salary Slip - {entry.employee.full_name} - {format_slip_month(entry.month)}"))
    return bytes(pdf.output())
