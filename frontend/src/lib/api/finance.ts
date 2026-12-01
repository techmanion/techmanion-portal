import type {
  BankAccount,
  BankAccountPayload,
  BankTransactionPayload,
  BankTransferPayload,
  BankTransferResult,
  Expense,
  ExpensePayload,
  FinanceIncome,
  FinanceOverview,
  MiscIncome,
  MiscIncomePayload,
  PayrollBackfillBankPayload,
  PayrollEntry,
  PayrollMarkPaidPayload,
  SalarySlipEmailSummary,
} from "../../types";
import { api, apiBlob } from "./client";

export interface PayrollEntryPayload {
  employeeId: number;
  month: string;
  baseCompensation: number;
  bonus: number;
  holidayCompensation: number;
  commissionAmount: number;
  adjustment: number;
  currency: string;
  notes: string | null;
  pkrEquivalent?: number | null;
}

export function getFinanceOverview(month?: string) {
  return api<FinanceOverview>(`/admin/finance/overview${month ? `?month=${month}` : ""}`);
}

export function listFinanceIncome() {
  return api<FinanceIncome[]>("/admin/finance/income");
}

export function listExpenses() {
  return api<Expense[]>("/admin/finance/expenses");
}

export function createExpense(payload: ExpensePayload) {
  return api<Expense>("/admin/finance/expenses", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateExpense(expenseId: number, payload: ExpensePayload) {
  return api<Expense>(`/admin/finance/expenses/${expenseId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteExpense(expenseId: number) {
  return api<void>(`/admin/finance/expenses/${expenseId}`, { method: "DELETE" });
}

export function listMiscIncome() {
  return api<MiscIncome[]>("/admin/finance/misc-income");
}

export async function getMiscIncome(miscIncomeId: number): Promise<MiscIncome | undefined> {
  const rows = await listMiscIncome();
  return rows.find((row) => row.id === miscIncomeId);
}

export function createMiscIncome(payload: MiscIncomePayload) {
  return api<MiscIncome>("/admin/finance/misc-income", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateMiscIncome(miscIncomeId: number, payload: MiscIncomePayload) {
  return api<MiscIncome>(`/admin/finance/misc-income/${miscIncomeId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteMiscIncome(miscIncomeId: number) {
  return api<void>(`/admin/finance/misc-income/${miscIncomeId}`, { method: "DELETE" });
}

export function listPayrollEntries(month: string) {
  return api<PayrollEntry[]>(`/admin/finance/payroll?month=${encodeURIComponent(month)}`);
}

export async function getPayrollEntry(
  month: string,
  entryId: number,
): Promise<PayrollEntry | undefined> {
  const entries = await listPayrollEntries(month);
  return entries.find((entry) => entry.id === entryId);
}

export function generatePayroll(month: string) {
  return api<PayrollEntry[]>(`/admin/finance/payroll/generate?month=${encodeURIComponent(month)}`, {
    method: "POST",
  });
}

/** Emails the given entries' slips; already-emailed ones are skipped unless resend is true. */
export function emailSalarySlips(month: string, entryIds: number[], resend = true) {
  return api<SalarySlipEmailSummary>("/admin/finance/payroll/email-slips", {
    method: "POST",
    body: JSON.stringify({ month, entryIds, resend }),
  });
}

/** One slip comes back as a PDF, several as a zip. */
export function downloadSalarySlips(entryIds: number[]) {
  const query = entryIds.map((id) => `ids=${id}`).join("&");
  return apiBlob(`/admin/finance/payroll/slips/download?${query}`);
}

export function emailSalarySlip(entryId: number) {
  return api<SalarySlipEmailSummary>(`/admin/finance/payroll/${entryId}/email-slip`, {
    method: "POST",
  });
}

export function createPayrollEntry(payload: PayrollEntryPayload) {
  return api<PayrollEntry>("/admin/finance/payroll", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updatePayrollEntry(
  entryId: number,
  payload: Omit<PayrollEntryPayload, "employeeId" | "month">,
) {
  return api<PayrollEntry>(`/admin/finance/payroll/${entryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deletePayrollEntry(entryId: number) {
  return api<void>(`/admin/finance/payroll/${entryId}`, { method: "DELETE" });
}

export function markPayrollPaid(entryId: number, payload: PayrollMarkPaidPayload) {
  return api<PayrollEntry>(`/admin/finance/payroll/${entryId}/pay`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function backfillPayrollBank(entryId: number, payload: PayrollBackfillBankPayload) {
  return api<PayrollEntry>(`/admin/finance/payroll/${entryId}/backfill-bank`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listBankAccounts() {
  return api<BankAccount[]>("/admin/finance/bank-accounts");
}

export function getBankAccount(accountId: number) {
  return api<BankAccount>(`/admin/finance/bank-accounts/${accountId}`);
}

export function createBankAccount(payload: BankAccountPayload) {
  return api<BankAccount>("/admin/finance/bank-accounts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateBankAccount(accountId: number, payload: BankAccountPayload) {
  return api<BankAccount>(`/admin/finance/bank-accounts/${accountId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function addBankCredit(accountId: number, payload: BankTransactionPayload) {
  return api<BankAccount>(`/admin/finance/bank-accounts/${accountId}/credit`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function addBankDebit(accountId: number, payload: BankTransactionPayload) {
  return api<BankAccount>(`/admin/finance/bank-accounts/${accountId}/debit`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createBankTransfer(payload: BankTransferPayload) {
  return api<BankTransferResult>("/admin/finance/bank-transfers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
