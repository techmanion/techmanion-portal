import { Icon, IconButton } from "../atoms";
import { NotInTotalsTag, StatusChip } from "../atoms/Badge";
import { EmployeeCell } from "../molecules/EmployeeCell";
import { formatDate, formatMoney } from "../../lib/format";
import type { PayrollEntry } from "../../types";
import { DataTable, TableHeadRow, TableRow } from "./DataTable";

export function PayrollTable({
  entries,
  selectedIds,
  onToggleSelected,
  onToggleAll,
  onMarkPaid,
  onBackfillBank,
  onPrintSlip,
  onEmailSlip,
  onEdit,
  onDelete,
}: {
  entries: PayrollEntry[];
  selectedIds: Set<number>;
  onToggleSelected: (entry: PayrollEntry) => void;
  onToggleAll: (selectAll: boolean) => void;
  onMarkPaid: (entry: PayrollEntry) => void;
  onBackfillBank: (entry: PayrollEntry) => void;
  onPrintSlip: (entry: PayrollEntry) => void;
  onEmailSlip: (entry: PayrollEntry) => void;
  onEdit: (entry: PayrollEntry) => void;
  onDelete: (entry: PayrollEntry) => void;
}) {
  const allSelected = entries.length > 0 && entries.every((entry) => selectedIds.has(entry.id));
  const someSelected = !allSelected && entries.some((entry) => selectedIds.has(entry.id));
  return (
    <DataTable minWidth="1180px">
      <thead>
        <TableHeadRow>
          <th className="w-10 py-3 pl-6">
            <input
              type="checkbox"
              aria-label="Select all payroll entries"
              className="size-4 accent-primary"
              checked={allSelected}
              ref={(input) => {
                if (input) input.indeterminate = someSelected;
              }}
              onChange={() => onToggleAll(!allSelected)}
            />
          </th>
          <th className="px-3 py-3 font-medium">Employee</th>
          <th className="px-3 py-3 text-right font-medium">Base Compensation</th>
          <th className="px-3 py-3 text-right font-medium">Bonus &amp; Holiday</th>
          <th className="px-3 py-3 text-right font-medium">Commission</th>
          <th className="px-3 py-3 text-right font-medium">Adjustment</th>
          <th className="px-3 py-3 text-right font-medium">Final Amount</th>
          <th className="px-3 py-3 font-medium">Status</th>
          <th className="px-3 py-3 font-medium">Actions</th>
        </TableHeadRow>
      </thead>
      <tbody className="divide-y divide-outline-variant/30">
        {entries.map((entry) => (
          <TableRow key={entry.id}>
            <td className="py-3 pl-6">
              <input
                type="checkbox"
                aria-label={`Select ${entry.employeeName}`}
                className="size-4 accent-primary"
                checked={selectedIds.has(entry.id)}
                onChange={() => onToggleSelected(entry)}
              />
            </td>
            <td className="px-3">
              <EmployeeCell name={entry.employeeName} subtitle={`Employee #${entry.employeeId}`} />
              {entry.excludedFromTotals && <NotInTotalsTag />}
            </td>
            <td className="px-3 text-right text-sm">
              {formatMoney(entry.baseCompensation, entry.currency)}
            </td>
            <td className="px-3 text-right text-sm">
              {formatMoney(entry.bonus + entry.holidayCompensation, entry.currency)}
            </td>
            <td className="px-3 text-right text-sm">
              {formatMoney(entry.commissionAmount, entry.currency)}
            </td>
            <td
              className={`px-3 text-right text-sm ${entry.adjustment < 0 ? "text-error" : "text-on-surface"}`}
            >
              {formatMoney(entry.adjustment, entry.currency)}
            </td>
            <td className="px-3 text-right text-sm font-semibold">
              {formatMoney(entry.finalAmount, entry.currency)}
              {entry.pkrEquivalent != null && entry.currency !== "PKR" && (
                <span className="mt-0.5 block text-xs font-normal text-on-surface-variant">
                  ≈ {formatMoney(entry.pkrEquivalent, "PKR")}
                </span>
              )}
            </td>
            <td className="px-3">
              <StatusChip value={entry.status} />
              {entry.slipEmailedAt && (
                <span className="mt-1 flex items-center gap-1 text-xs text-on-surface-variant">
                  <Icon className="text-[14px]">mark_email_read</Icon>
                  Slip emailed {formatDate(entry.slipEmailedAt)}
                </span>
              )}
            </td>
            <td className="px-3">
              <div className="flex items-center gap-0.5">
                {entry.status !== "PAID" && (
                  <button
                    className="rounded-full px-2.5 py-1.5 text-xs text-primary hover:bg-primary/10"
                    onClick={() => onMarkPaid(entry)}
                  >
                    Mark paid
                  </button>
                )}
                {entry.status === "PAID" && !entry.bankTransactionId && (
                  <button
                    className="rounded-full px-2.5 py-1.5 text-xs text-primary hover:bg-primary/10"
                    onClick={() => onBackfillBank(entry)}
                  >
                    Link bank account
                  </button>
                )}
                <IconButton
                  size="sm"
                  aria-label={`Print salary slip for ${entry.employeeName}`}
                  title="Print salary slip"
                  onClick={() => onPrintSlip(entry)}
                >
                  <Icon className="text-[18px]">print</Icon>
                </IconButton>
                <IconButton
                  size="sm"
                  aria-label={`Email salary slip to ${entry.employeeName}`}
                  title={entry.slipEmailedAt ? "Resend salary slip" : "Email salary slip"}
                  onClick={() => onEmailSlip(entry)}
                >
                  <Icon className="text-[18px]">{entry.slipEmailedAt ? "forward_to_inbox" : "mail"}</Icon>
                </IconButton>
                <IconButton
                  size="sm"
                  aria-label={`Edit ${entry.employeeName}`}
                  onClick={() => onEdit(entry)}
                >
                  <Icon className="text-[18px]">edit</Icon>
                </IconButton>
                <IconButton
                  size="sm"
                  aria-label={`Delete ${entry.employeeName}`}
                  onClick={() => onDelete(entry)}
                >
                  <Icon className="text-[18px]">delete</Icon>
                </IconButton>
              </div>
            </td>
          </TableRow>
        ))}
      </tbody>
    </DataTable>
  );
}
