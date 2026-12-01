import { describe, expect, it } from "vitest";
import type { BankAccount, Expense, ExpensePayload } from "../types";
import { prefillFromPrevious, recentExpensesByTitle } from "./expenseSuggestions";

const expense = (overrides: Partial<Expense>): Expense => ({
  id: 1,
  title: "Office rent",
  category: "Rent",
  label: "Lahore office",
  amount: 15000000,
  currency: "PKR",
  expenseType: "MONTHLY_RECURRING",
  frequency: "MONTHLY",
  date: "2026-10-01",
  notes: "October",
  bankAccountId: 2,
  bankTransactionId: 10,
  excludedFromTotals: false,
  ...overrides,
});

const account = (id: number, currency: BankAccount["currency"] = "PKR"): BankAccount => ({
  id,
  name: `Account ${id}`,
  bankName: "Bank",
  currency,
  openingBalance: 0,
  openingBalancePkr: null,
  isActive: true,
  excludeFromTotals: false,
  accountIdentifier: null,
  notes: null,
  balance: 0,
  transactions: [],
});

const defaults: ExpensePayload = {
  title: "",
  category: "",
  label: null,
  amount: 0,
  currency: "PKR",
  expenseType: "ONE_TIME",
  frequency: null,
  date: "2026-12-01",
  notes: null,
  bankAccountId: 1,
  pkrEquivalent: null,
};

describe("recentExpensesByTitle", () => {
  it("keeps the latest expense per title, ignoring case, most recent first", () => {
    const latest = recentExpensesByTitle([
      expense({ id: 1, title: "Office rent", date: "2026-09-01" }),
      expense({ id: 2, title: "office rent", date: "2026-11-01" }),
      expense({ id: 3, title: "Internet", date: "2026-10-15" }),
    ]);
    expect([...latest.values()].map((row) => row.id)).toEqual([2, 3]);
    expect(latest.get("office rent")?.id).toBe(2);
  });
});

describe("prefillFromPrevious", () => {
  const accounts = [account(1), account(2, "USD")];

  it("fills empty fields and untouched defaults from the previous expense", () => {
    const next = prefillFromPrevious({ ...defaults, title: "Office rent" }, expense({}), defaults, accounts);
    expect(next).toMatchObject({
      title: "Office rent",
      category: "Rent",
      label: "Lahore office",
      amount: 15000000,
      expenseType: "MONTHLY_RECURRING",
      frequency: "MONTHLY",
      bankAccountId: 2,
      currency: "USD",
      date: "2026-12-01",
      notes: null,
    });
  });

  it("never overwrites what the user already entered", () => {
    const entered = { ...defaults, title: "Office rent", category: "Facilities", amount: 500, bankAccountId: 3 };
    const next = prefillFromPrevious(entered, expense({}), defaults, [...accounts, account(3)]);
    expect(next).toMatchObject({ category: "Facilities", amount: 500, bankAccountId: 3 });
  });

  it("leaves the bank account alone when the previous one no longer exists", () => {
    const next = prefillFromPrevious({ ...defaults }, expense({ bankAccountId: 99 }), defaults, accounts);
    expect(next.bankAccountId).toBe(1);
  });
});
