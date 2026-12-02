import { useState } from "react";
import { Button, Icon, Input, Select, Textarea } from "../atoms";
import { SectionHeading } from "../atoms/Typography";
import { FormDialog, FormField, MoneyInput } from "../molecules";
import { formatDate, formatMoney } from "../../lib/format";
import { SALARY_REASON_LABELS, SALARY_REASONS, salaryChange } from "../../lib/salaryHistory";
import type { Employee } from "../../types";

export function CompensationPanel({
  employee,
  salary,
  effectiveDate,
  commissionRate,
  commissionBasis,
  reason,
  note,
  onReasonChange,
  onNoteChange,
  onSalaryChange,
  onEffectiveDateChange,
  onCommissionRateChange,
  onCommissionBasisChange,
  onSubmit,
}: {
  employee: Employee;
  salary: number;
  effectiveDate: string;
  commissionRate: number | null;
  commissionBasis: string | null;
  reason: string;
  note: string;
  onReasonChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onSalaryChange: (value: number) => void;
  onEffectiveDateChange: (value: string) => void;
  onCommissionRateChange: (value: number | null) => void;
  onCommissionBasisChange: (value: string | null) => void;
  onSubmit: () => Promise<void>;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const history = employee.salaryHistory ?? [];
  const preview = salary > 0 ? salaryChange(salary, employee.currentSalary) : null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await onSubmit();
      setDialogOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Compensation could not be revised.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="surface-panel mt-8 max-w-5xl p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <SectionHeading>Current Compensation</SectionHeading>
        <Button size="sm" onClick={() => { setError(""); setDialogOpen(true); }}>
          <Icon className="text-[16px]">add</Icon>Add revision
        </Button>
      </div>
      <div className="text-2xl font-semibold text-on-surface">
        {employee.currentSalary
          ? formatMoney(employee.currentSalary.baseAmount, employee.currentSalary.currency)
          : "Not set"}
      </div>
      <span className="mt-1.5 block text-sm text-on-surface-variant">Fixed monthly salary</span>
      {employee.currentSalary?.commissionRate != null && (
        <span className="mt-1 block text-sm text-on-surface-variant">
          Commission: {employee.currentSalary.commissionRate}%
          {employee.currentSalary.commissionBasis ? ` · ${employee.currentSalary.commissionBasis}` : ""}
        </span>
      )}

      <FormDialog
        open={dialogOpen}
        title="Add compensation revision"
        description={`Update ${employee.fullName}'s monthly compensation.`}
        icon="payments"
        submitLabel="Save revision"
        submitting={submitting}
        submitDisabled={salary <= 0}
        error={error}
        onSubmit={submit}
        onClose={() => { setDialogOpen(false); setError(""); }}
      >
        <FormField label="Revised monthly amount">
          <MoneyInput value={salary} onChange={onSalaryChange} required />
        </FormField>
        {preview && (
          <p className="-mt-2 text-sm text-on-surface-variant">
            {preview.text} from current {formatMoney(employee.currentSalary!.baseAmount, employee.currentSalary!.currency)}
          </p>
        )}
        <FormField label="Reason">
          <Select value={reason} onChange={(event) => onReasonChange(event.target.value)}>
            {Object.entries(SALARY_REASONS).map(([value, text]) => (
              <option key={value} value={value}>{text}</option>
            ))}
          </Select>
        </FormField>
        <FormField label="Effective date">
          <Input type="date" value={effectiveDate} onChange={(event) => onEffectiveDateChange(event.target.value)} required />
        </FormField>
        {employee.compensationType === "COMMISSION" && (
          <>
            <FormField label="Commission rate" hint="Percentage, e.g. 5 for 5%.">
              <Input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={commissionRate ?? ""}
                onChange={(event) => onCommissionRateChange(event.target.value === "" ? null : Number(event.target.value))}
              />
            </FormField>
            <FormField label="Commission basis" hint="e.g. % of closed deal value.">
              <Input
                value={commissionBasis ?? ""}
                onChange={(event) => onCommissionBasisChange(event.target.value || null)}
              />
            </FormField>
          </>
        )}
        <FormField label="Note" hint="Optional, e.g. 2026 annual review.">
          <Textarea value={note} maxLength={1000} onChange={(event) => onNoteChange(event.target.value)} className="!min-h-16" />
        </FormField>
      </FormDialog>

      <div className="mt-8 border-t border-outline-variant/60 pt-6">
        <SectionHeading>Salary history</SectionHeading>
        {history.length === 0 ? (
          <p className="mt-3 text-sm text-on-surface-variant">No salary recorded yet.</p>
        ) : (
          <ol className="mt-4 divide-y divide-outline-variant/40">
            {history.map((row, index) => {
              const change = salaryChange(row.baseAmount, history[index + 1], row.currency);
              return (
                <li key={row.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-on-surface">
                      {SALARY_REASON_LABELS[row.reason] ?? row.reason}
                      {row.effectiveDate > today && (
                        <span className="ml-2 rounded-full bg-tertiary/10 px-2 py-0.5 text-[11px] font-medium text-tertiary">Upcoming</span>
                      )}
                    </div>
                    <div className="text-xs text-on-surface-variant">Effective {formatDate(row.effectiveDate)}</div>
                    {row.note && <p className="mt-1 whitespace-pre-line text-sm text-on-surface-variant">{row.note}</p>}
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold text-on-surface">{formatMoney(row.baseAmount, row.currency)}</div>
                    {change && change.diff !== 0 && (
                      <div className={`text-xs font-medium ${change.diff > 0 ? "text-primary" : "text-error"}`}>{change.text}</div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
