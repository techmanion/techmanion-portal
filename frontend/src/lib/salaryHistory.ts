import { formatMoney } from "./format";
import type { Salary } from "../types";

export const SALARY_REASONS: Record<string, string> = {
  ANNUAL_INCREMENT: "Annual increment",
  PROMOTION: "Promotion",
  CONFIRMATION: "Probation confirmation",
  ADJUSTMENT: "Adjustment",
  CORRECTION: "Correction",
};

export const SALARY_REASON_LABELS: Record<string, string> = { ...SALARY_REASONS, HIRE: "Joining salary", RATE_CHANGE: "Revision" };

/** Change from `previous` to `amount`, e.g. "+15,000 (+15.0%)"; null when currencies differ. */
export function salaryChange(amount: number, previous?: Salary, currency = previous?.currency) {
  if (!previous || previous.currency !== currency) return null;
  const diff = amount - previous.baseAmount;
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
  const money = formatMoney(Math.abs(diff), currency).replace(/^-/, "");
  const percent = previous.baseAmount ? ` (${sign}${Math.abs((diff / previous.baseAmount) * 100).toFixed(1)}%)` : "";
  return { diff, text: `${sign}${money}${percent}` };
}
