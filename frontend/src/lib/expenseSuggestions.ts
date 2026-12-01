import type { BankAccount, Expense, ExpensePayload } from "../types";

/** Unique titles, most recently used first, each with the latest expense that used it. */
export function recentExpensesByTitle(expenses: Expense[]): Map<string, Expense> {
  const latest = new Map<string, Expense>();
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  for (const row of sorted) {
    const key = row.title.trim().toLowerCase();
    if (key && !latest.has(key)) latest.set(key, row);
  }
  return latest;
}

/**
 * Fill the fields a previous expense with the same title had, without overwriting anything
 * the user has already entered. Bank account and type count as untouched while they still
 * hold their defaults.
 */
export function prefillFromPrevious(
  current: ExpensePayload,
  previous: Expense,
  defaults: ExpensePayload,
  bankAccounts: BankAccount[],
): ExpensePayload {
  const next = { ...current };
  if (!next.category.trim()) next.category = previous.category;
  if (!next.label) next.label = previous.label;
  if (!next.amount) next.amount = previous.amount;
  if (next.expenseType === defaults.expenseType) {
    next.expenseType = previous.expenseType;
    next.frequency = previous.frequency;
  }
  const account = bankAccounts.find((row) => row.id === previous.bankAccountId);
  const bankUntouched = !next.bankAccountId || next.bankAccountId === defaults.bankAccountId;
  if (account && bankUntouched) {
    next.bankAccountId = account.id;
    next.currency = account.currency;
    next.pkrEquivalent = null;
  }
  return next;
}
