import { describe, expect, it } from "vitest";
import { salaryChange } from "./salaryHistory";
import type { Salary } from "../types";

const previous: Salary = {
  id: 1,
  baseAmount: 10_000_000,
  currency: "PKR",
  commissionRate: null,
  commissionBasis: null,
  effectiveDate: "2025-01-01",
  reason: "HIRE",
  note: null,
};

describe("salaryChange", () => {
  it("shows the raise as an amount and a percentage", () => {
    const change = salaryChange(11_500_000, previous);
    expect(change?.diff).toBe(1_500_000);
    expect(change?.text).toMatch(/^\+.*15,000 \(\+15\.0%\)$/);
  });

  it("marks a decrease with a minus sign", () => {
    expect(salaryChange(9_000_000, previous)?.text).toMatch(/^−.*10,000 \(−10\.0%\)$/);
  });

  it("is null without a previous salary or across currencies", () => {
    expect(salaryChange(100, undefined)).toBeNull();
    expect(salaryChange(100, previous, "USD")).toBeNull();
  });
});
