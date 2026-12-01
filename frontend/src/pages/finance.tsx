import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Icon, Loading, Select } from "../components/atoms";
import { ConfirmDialog, EmptyState, FilterSelect, FormDialog, FormField, MoneyInput, MonthInput, SearchInput } from "../components/molecules";
import {
  BankAccountsTable,
  ExpensesTable,
  FinanceIncomeTable,
  FinanceOverviewPanel,
  FilterToolbar,
  MiscIncomeTable,
  PageHeader,
  PayrollSummary,
  PayrollTable,
} from "../components/organisms";
import { useClearSearchParams, useSearchParamState, useSearchParamsUpdater } from "../hooks/useSearchParamState";
import {
  backfillPayrollBank,
  deleteExpense,
  deleteMiscIncome,
  deletePayrollEntry,
  downloadSalarySlips,
  emailSalarySlip,
  emailSalarySlips,
  generatePayroll,
  getFinanceOverview,
  listBankAccounts,
  listExpenses,
  listFinanceIncome,
  listMiscIncome,
  listPayrollEntries,
  markPayrollPaid,
} from "../lib/api/finance";
import { currentMonth, formatCurrencyTotals, formatMonth, label } from "../lib/format";
import { bankAccountOptionLabel, defaultBankAccountId, distinctValues, EXPENSE_TYPES, PROJECT_CURRENCIES } from "../lib/options";
import { useToast } from "../toast";
import type { BankAccount, Expense, FinanceIncome, FinanceOverview, MiscIncome, PayrollEntry, SalarySlipEmailSummary } from "../types";

const tabs = ["Overview", "Payroll", "Income", "Expenses", "Bank Accounts"] as const;
type FinanceTab = (typeof tabs)[number];

const ALL_TIME = "all";
const INCOME_FILTER_PARAMS = ["period", "search", "source", "currency"] as const;
const EXPENSE_FILTER_PARAMS = ["period", "search", "category", "label", "type", "account"] as const;
const NO_ACCOUNT = "none";

function resolveTab(value: string): FinanceTab {
  return tabs.find((tab) => tab.toLowerCase() === value) ?? "Overview";
}

function matchesSearch(search: string, values: (string | null)[]): boolean {
  const term = search.trim().toLowerCase();
  return !term || values.some((value) => value?.toLowerCase().includes(term));
}

export function FinancePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [tabParam] = useSearchParamState("tab", "overview");
  const activeTab = resolveTab(tabParam);
  const thisMonth = currentMonth();
  const [month, setMonth] = useSearchParamState("month", thisMonth);
  const [period, setPeriod] = useSearchParamState("period", thisMonth);
  const [search, setSearch] = useSearchParamState("search");
  const [status, setStatus] = useSearchParamState("status");
  const [overviewScope, setOverviewScope] = useSearchParamState("overview");
  const overviewMonth = overviewScope === "all" ? undefined : thisMonth;
  const [source, setSource] = useSearchParamState("source");
  const [currencyFilter, setCurrencyFilter] = useSearchParamState("currency");
  const [category, setCategory] = useSearchParamState("category");
  const [labelFilter, setLabelFilter] = useSearchParamState("label");
  const [expenseType, setExpenseType] = useSearchParamState("type");
  const [accountFilter, setAccountFilter] = useSearchParamState("account");
  const clearSearchParams = useClearSearchParams();
  const updateSearchParams = useSearchParamsUpdater();
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [income, setIncome] = useState<FinanceIncome[]>([]);
  const [miscIncome, setMiscIncome] = useState<MiscIncome[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmExpense, setConfirmExpense] = useState<Expense | null>(null);
  const [confirmMiscIncome, setConfirmMiscIncome] = useState<MiscIncome | null>(null);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [confirmPayroll, setConfirmPayroll] = useState<PayrollEntry | null>(null);
  const [confirmEmailSlips, setConfirmEmailSlips] = useState(false);
  const [emailTarget, setEmailTarget] = useState<PayrollEntry | null>(null);
  const [sendingSlips, setSendingSlips] = useState(false);
  const [downloadingSlips, setDownloadingSlips] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [selectionMonth, setSelectionMonth] = useState(month);
  if (selectionMonth !== month) {
    setSelectionMonth(month);
    setSelectedIds(new Set());
  }
  const [payTarget, setPayTarget] = useState<PayrollEntry | null>(null);
  const [payBankAccountId, setPayBankAccountId] = useState<number | "">("");
  const [payPkrEquivalent, setPayPkrEquivalent] = useState<number>(0);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState("");
  const [backfillTarget, setBackfillTarget] = useState<PayrollEntry | null>(null);
  const [backfillBankAccountId, setBackfillBankAccountId] = useState<number | "">("");
  const [backfillPkrEquivalent, setBackfillPkrEquivalent] = useState<number>(0);
  const [backfillSubmitting, setBackfillSubmitting] = useState(false);
  const [backfillError, setBackfillError] = useState("");

  useEffect(() => {
    listBankAccounts().then(setBankAccounts).catch(() => undefined);
  }, []);

  useEffect(() => {
    let stale = false;
    const request =
      activeTab === "Overview"
        ? getFinanceOverview(overviewMonth).then((result) => { if (!stale) setOverview(result); })
        : activeTab === "Income"
          ? Promise.all([listFinanceIncome().then(setIncome), listMiscIncome().then(setMiscIncome)])
          : activeTab === "Expenses"
            ? listExpenses().then(setExpenses)
            : activeTab === "Bank Accounts"
              ? listBankAccounts().then(setBankAccounts)
              : listPayrollEntries(month).then(setEntries);
    request.catch((reason: Error) => setError(reason.message)).finally(() => setLoading(false));
    return () => { stale = true; };
  }, [activeTab, month, overviewMonth]);

  const visiblePayroll = useMemo(
    () =>
      entries.filter(
        (entry) =>
          (!search || entry.employeeName.toLowerCase().includes(search.toLowerCase())) &&
          (!status || entry.status === status),
      ),
    [entries, search, status],
  );
  const inPeriod = (date: string) => period === ALL_TIME || date.startsWith(period);
  const visibleIncome = source === "other" ? [] : income.filter(
    (row) =>
      inPeriod(row.date) &&
      (!currencyFilter || row.currency === currencyFilter) &&
      matchesSearch(search, [row.projectName, row.clientName, row.reference, row.notes]),
  );
  const visibleMiscIncome = source === "project" ? [] : miscIncome.filter(
    (row) =>
      inPeriod(row.date) &&
      (!currencyFilter || row.currency === currencyFilter) &&
      matchesSearch(search, [row.title, row.notes]),
  );
  const bankAccountNames = useMemo(() => new Map(bankAccounts.map((account) => [account.id, account.name])), [bankAccounts]);
  const visibleExpenses = expenses.filter(
    (row) =>
      inPeriod(row.date) &&
      (!category || row.category.toLowerCase() === category.toLowerCase()) &&
      (!labelFilter || row.label?.toLowerCase() === labelFilter.toLowerCase()) &&
      (!expenseType || row.expenseType === expenseType) &&
      (!accountFilter || (accountFilter === NO_ACCOUNT ? !row.bankAccountId : String(row.bankAccountId) === accountFilter)) &&
      matchesSearch(search, [row.title, row.category, row.label, row.notes, row.bankAccountId ? bankAccountNames.get(row.bankAccountId) ?? null : null]),
  );
  const expenseAccounts = useMemo(
    () => bankAccounts.filter((account) => expenses.some((row) => row.bankAccountId === account.id)),
    [bankAccounts, expenses],
  );
  const hasUnlinkedExpenses = expenses.some((row) => !row.bankAccountId);
  const expenseCategories = useMemo(() => distinctValues(expenses.map((row) => row.category)), [expenses]);
  const expenseLabels = useMemo(() => distinctValues(expenses.map((row) => row.label)), [expenses]);
  const hasPeriodFilter = period !== thisMonth;
  const hasIncomeFilters = Boolean(hasPeriodFilter || search || source || currencyFilter);
  const hasExpenseFilters = Boolean(hasPeriodFilter || search || category || labelFilter || expenseType || accountFilter);
  const periodControls = (
    <>
      <MonthInput
        labelText="Filter by month"
        value={period === ALL_TIME ? "" : period}
        onChange={setPeriod}
        placeholder="All time"
        className="bg-surface-container-highest"
      />
      <Button variant="ghost" size="sm" onClick={() => setPeriod(period === ALL_TIME ? "" : ALL_TIME)}>
        <Icon className="text-[16px]">{period === ALL_TIME ? "today" : "date_range"}</Icon>
        {period === ALL_TIME ? "This month" : "All time"}
      </Button>
    </>
  );
  const payrollTotals = useMemo(() => {
    const counted = entries.filter((row) => !row.excludedFromTotals);
    const excluded = entries.filter((row) => row.excludedFromTotals);
    return {
      base: counted.reduce((sum, row) => sum + row.baseCompensation, 0),
      bonusAndHoliday: counted.reduce((sum, row) => sum + row.bonus + row.holidayCompensation, 0),
      commission: counted.reduce((sum, row) => sum + row.commissionAmount, 0),
      adjustment: counted.reduce((sum, row) => sum + row.adjustment, 0),
      final: counted.reduce((sum, row) => sum + row.finalAmount, 0),
      excludedCount: excluded.length,
      excludedTotal: excluded.reduce((sum, row) => sum + row.finalAmount, 0),
      paidCount: entries.filter((row) => row.status === "PAID").length,
      pendingCount: entries.filter((row) => row.status === "PENDING").length,
    };
  }, [entries]);
  const currency = entries[0]?.currency ?? "PKR";
  const paidPct = entries.length ? (payrollTotals.paidCount / entries.length) * 100 : 0;
  const monthLabel = formatMonth(month);
  const selectedEntries = entries.filter((row) => selectedIds.has(row.id));
  const selectedAlreadyEmailed = selectedEntries.filter((row) => row.slipEmailedAt).length;

  function toggleSelected(entry: PayrollEntry) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(entry.id)) next.add(entry.id);
      return next;
    });
  }

  function toggleAllVisible(selectAll: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const row of visiblePayroll) {
        if (selectAll) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });
  }

  async function downloadSlips(targets: PayrollEntry[]) {
    setDownloadingSlips(true);
    try {
      const blob = await downloadSalarySlips(targets.map((row) => row.id));
      const single = targets.length === 1 ? targets[0] : null;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = single
        ? `Salary-Slip-${single.employeeName.replace(/[^A-Za-z0-9]+/g, "-")}-${single.month}.pdf`
        : `Salary-Slips-${month}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Salary slips could not be downloaded.");
    } finally {
      setDownloadingSlips(false);
    }
  }

  function reportSlipEmails(summary: SalarySlipEmailSummary) {
    if (summary.sent) toast.success(`Emailed ${summary.sent} salary slip${summary.sent === 1 ? "" : "s"}.`);
    const failed = summary.results.filter((row) => row.status === "FAILED");
    if (failed.length) toast.error(`Couldn't email ${failed.map((row) => `${row.employeeName} (${row.detail ?? "unknown error"})`).join(", ")}.`);
    if (!summary.sent && !failed.length) toast.success("No new salary slips to email.");
  }

  async function sendSlipEmails(targets: PayrollEntry[]) {
    setConfirmEmailSlips(false);
    setEmailTarget(null);
    setSendingSlips(true);
    try {
      reportSlipEmails(
        targets.length === 1
          ? await emailSalarySlip(targets[0].id)
          : await emailSalarySlips(month, targets.map((row) => row.id)),
      );
      await listPayrollEntries(month).then(setEntries);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Salary slips could not be emailed.");
    } finally {
      setSendingSlips(false);
    }
  }

  async function generate() {
    setConfirmGenerate(false);
    setError("");
    try {
      const generated = await generatePayroll(month);
      await listPayrollEntries(month).then(setEntries);
      toast.success(`Payroll generated for ${generated.length} employee${generated.length === 1 ? "" : "s"}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Payroll could not be generated.");
    }
  }

  function openMarkPaid(entry: PayrollEntry) {
    setPayTarget(entry);
    setPayBankAccountId(defaultBankAccountId(bankAccounts) ?? "");
    setPayPkrEquivalent(0);
    setPayError("");
  }

  const payAccount = bankAccounts.find((account) => account.id === payBankAccountId) ?? null;

  async function submitMarkPaid(event: React.FormEvent) {
    event.preventDefault();
    if (!payTarget || !payBankAccountId) return;
    setPaySubmitting(true);
    setPayError("");
    try {
      await markPayrollPaid(payTarget.id, {
        bankAccountId: payBankAccountId,
        pkrEquivalent: payAccount && payAccount.currency !== "PKR" ? payPkrEquivalent : null,
      });
      await listPayrollEntries(month).then(setEntries);
      toast.success(`Marked ${payTarget.employeeName} as paid.`);
      setPayTarget(null);
    } catch (reason) {
      setPayError(reason instanceof Error ? reason.message : "Payroll entry could not be marked paid.");
    } finally {
      setPaySubmitting(false);
    }
  }

  function openBackfillBank(entry: PayrollEntry) {
    setBackfillTarget(entry);
    setBackfillBankAccountId(defaultBankAccountId(bankAccounts) ?? "");
    setBackfillPkrEquivalent(0);
    setBackfillError("");
  }

  const backfillAccount = bankAccounts.find((account) => account.id === backfillBankAccountId) ?? null;

  async function submitBackfillBank(event: React.FormEvent) {
    event.preventDefault();
    if (!backfillTarget || !backfillBankAccountId) return;
    setBackfillSubmitting(true);
    setBackfillError("");
    try {
      await backfillPayrollBank(backfillTarget.id, {
        bankAccountId: backfillBankAccountId,
        pkrEquivalent: backfillAccount && backfillAccount.currency !== "PKR" ? backfillPkrEquivalent : null,
      });
      await listPayrollEntries(month).then(setEntries);
      toast.success(`Linked ${backfillTarget.employeeName}'s payroll to a bank account.`);
      setBackfillTarget(null);
    } catch (reason) {
      setBackfillError(reason instanceof Error ? reason.message : "Payroll entry could not be linked.");
    } finally {
      setBackfillSubmitting(false);
    }
  }

  async function removePayroll() {
    if (!confirmPayroll) return;
    const entry = confirmPayroll;
    setConfirmPayroll(null);
    try {
      await deletePayrollEntry(entry.id);
      await listPayrollEntries(month).then(setEntries);
      toast.success("Payroll entry deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Payroll entry could not be deleted.");
    }
  }

  async function removeExpense() {
    if (!confirmExpense) return;
    const expense = confirmExpense;
    setConfirmExpense(null);
    try {
      await deleteExpense(expense.id);
      await listExpenses().then(setExpenses);
      toast.success("Expense deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Expense could not be deleted.");
    }
  }

  async function removeMiscIncome() {
    if (!confirmMiscIncome) return;
    const row = confirmMiscIncome;
    setConfirmMiscIncome(null);
    try {
      await deleteMiscIncome(row.id);
      await listMiscIncome().then(setMiscIncome);
      toast.success("Income deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Income could not be deleted.");
    }
  }

  const overviewOptions = [{ value: "", text: "This month" }, { value: "all", text: "Overall" }];
  const actions = activeTab === "Overview" ? (
    <div role="group" aria-label="Overview period" className="flex items-center gap-0.5 rounded-full bg-surface-container-high p-1">
      {overviewOptions.map((option) => {
        const selected = (overviewMonth ? "" : "all") === option.value;
        return (
          <button
            key={option.text}
            type="button"
            aria-pressed={selected}
            onClick={() => { if (!selected) { setLoading(true); setError(""); setOverviewScope(option.value); } }}
            className={`h-8 rounded-full px-4 text-sm font-medium transition ${selected ? "bg-primary text-on-primary" : "text-on-surface-variant hover:text-on-surface"}`}
          >
            {option.text}
          </button>
        );
      })}
    </div>
  ) : activeTab === "Payroll" ? (
    <>
      <MonthInput labelText="Payroll month" value={month} onChange={(value) => { setLoading(true); setError(""); setMonth(value); }} />
      <Button size="lg" onClick={() => setConfirmGenerate(true)}><Icon className="text-[18px]">add</Icon>Generate Payroll</Button>
      <Link to={`/finance/payroll/new?month=${month}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-surface-container-highest px-5 text-sm font-medium text-on-surface ring-1 ring-outline-variant/40 hover:bg-surface-bright"><Icon className="text-[18px]">add</Icon>Add entry</Link>
    </>
  ) : activeTab === "Income" ? (
    <Link to="/finance/misc-income/new" className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-on-primary shadow-md shadow-black/10 hover:brightness-105"><Icon className="text-[18px]">add</Icon>Add misc income</Link>
  ) : activeTab === "Expenses" ? (
    <Link to="/finance/expenses/new" className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-on-primary shadow-md shadow-black/10 hover:brightness-105"><Icon className="text-[18px]">add</Icon>Add expense</Link>
  ) : activeTab === "Bank Accounts" ? (
    <Link to="/finance/bank-accounts/new" className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-on-primary shadow-md shadow-black/10 hover:brightness-105"><Icon className="text-[18px]">add</Icon>Add account</Link>
  ) : undefined;

  return (
    <div className="mx-auto max-w-[1540px] px-6 py-7">
      <PageHeader className="mb-8 px-1" title="Finance" description="Track cash flow, payroll, income, and expenses." actions={actions} />
      <nav className="mb-6 flex gap-8 border-b border-outline-variant/60">
        {tabs.map((tab) => <button key={tab} onClick={() => { setLoading(true); setError(""); updateSearchParams({ tab: tab.toLowerCase(), search: undefined, status: undefined, source: undefined, currency: undefined, category: undefined, label: undefined, type: undefined, account: undefined }); }} className={`relative whitespace-nowrap pb-3 text-sm font-medium tracking-wide transition ${activeTab === tab ? "text-primary" : "text-on-surface-variant hover:text-on-surface"}`}>{tab}{activeTab === tab && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t-full bg-primary" />}</button>)}
      </nav>

      {error && <div className="mb-6 rounded-xl bg-error/10 px-4 py-3 text-sm text-error">{error}</div>}
      {loading && <div className="grid min-h-40 place-items-center"><Loading /></div>}

      {!loading && activeTab === "Overview" && overview && <FinanceOverviewPanel overview={overview} monthLabel={overviewMonth ? formatMonth(overviewMonth) : undefined} />}
      {!loading && activeTab === "Income" && (
        <div className="space-y-6">
          <section className="surface-panel overflow-hidden">
            <div className="bg-surface-container-high/30 px-6 py-4">
              <FilterToolbar>
                <SearchInput value={search} onChange={setSearch} placeholder="Search income..." className="lg:max-w-[380px]" />
                {periodControls}
                <FilterSelect value={source} onChange={setSource} labelText="Source" placeholder="Filter by source"><option value="project">Project payments</option><option value="other">Other income</option></FilterSelect>
                <FilterSelect value={currencyFilter} onChange={setCurrencyFilter} labelText="Currency" placeholder="Filter by currency">{PROJECT_CURRENCIES.map((option) => <option key={option} value={option}>{option}</option>)}</FilterSelect>
                {hasIncomeFilters && <Button variant="ghost" size="sm" onClick={() => clearSearchParams(INCOME_FILTER_PARAMS)}><Icon className="text-[16px]">filter_alt_off</Icon>Clear filters</Button>}
              </FilterToolbar>
            </div>
            <footer className="border-t border-outline-variant/30 bg-surface-container-highest/20 px-7 py-4 text-sm text-on-surface-variant">Showing {visibleIncome.length + visibleMiscIncome.length} of {income.length + miscIncome.length} income entries</footer>
          </section>
          {source !== "other" && (
            <section className="surface-panel overflow-hidden">
              {visibleIncome.length ? <FinanceIncomeTable income={visibleIncome} /> : <EmptyState>{income.length ? "No project payments match these filters." : "No project payments recorded yet."}</EmptyState>}
            </section>
          )}
          {source !== "project" && (
            <section className="surface-panel overflow-hidden">
              <h2 className="px-6 pt-5 text-sm font-medium text-on-surface-variant">Other income</h2>
              {visibleMiscIncome.length ? (
                <MiscIncomeTable
                  miscIncome={visibleMiscIncome}
                  onEdit={(row) => navigate(`/finance/misc-income/${row.id}/edit`)}
                  onCopy={(row) => navigate("/finance/misc-income/new", { state: { copyFrom: row } })}
                  onDelete={setConfirmMiscIncome}
                />
              ) : (
                <EmptyState>{miscIncome.length ? "No miscellaneous income matches these filters." : "No miscellaneous income recorded yet."}</EmptyState>
              )}
            </section>
          )}
        </div>
      )}
      {!loading && activeTab === "Expenses" && (
        <section className="surface-panel overflow-hidden">
          <div className="bg-surface-container-high/30 px-6 py-4">
            <FilterToolbar>
              <SearchInput value={search} onChange={setSearch} placeholder="Search expenses..." className="lg:max-w-[380px]" />
              {periodControls}
              <FilterSelect value={category} onChange={setCategory} labelText="Category" placeholder="Filter by category">{expenseCategories.map((option) => <option key={option} value={option}>{option}</option>)}</FilterSelect>
              {expenseLabels.length > 0 && <FilterSelect value={labelFilter} onChange={setLabelFilter} labelText="Label" placeholder="Filter by label">{expenseLabels.map((option) => <option key={option} value={option}>{option}</option>)}</FilterSelect>}
              <FilterSelect value={expenseType} onChange={setExpenseType} labelText="Type" placeholder="Filter by type">{EXPENSE_TYPES.map((option) => <option key={option} value={option}>{label(option)}</option>)}</FilterSelect>
              {(expenseAccounts.length > 0 || hasUnlinkedExpenses) && <FilterSelect value={accountFilter} onChange={setAccountFilter} labelText="Paid from" placeholder="Filter by account">{expenseAccounts.map((account) => <option key={account.id} value={String(account.id)}>{account.name}</option>)}{hasUnlinkedExpenses && <option value={NO_ACCOUNT}>Not linked</option>}</FilterSelect>}
              {hasExpenseFilters && <Button variant="ghost" size="sm" onClick={() => clearSearchParams(EXPENSE_FILTER_PARAMS)}><Icon className="text-[16px]">filter_alt_off</Icon>Clear filters</Button>}
            </FilterToolbar>
          </div>
          {visibleExpenses.length ? <ExpensesTable expenses={visibleExpenses} bankAccountNames={bankAccountNames} onEdit={(expense) => navigate(`/finance/expenses/${expense.id}/edit`)} onCopy={(expense) => navigate("/finance/expenses/new", { state: { copyFrom: expense } })} onDelete={setConfirmExpense} /> : <EmptyState>{expenses.length ? "No expenses match these filters." : "No expenses recorded yet."}</EmptyState>}
          <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant/30 bg-surface-container-highest/20 px-7 py-4 text-sm text-on-surface-variant"><span>Showing {visibleExpenses.length} of {expenses.length} expenses</span><span>{visibleExpenses.some((row) => row.excludedFromTotals) && <span className="mr-3">Not in totals: {formatCurrencyTotals(visibleExpenses.filter((row) => row.excludedFromTotals))}</span>}Total: <strong className="font-semibold text-on-surface">{formatCurrencyTotals(visibleExpenses.filter((row) => !row.excludedFromTotals))}</strong></span></footer>
        </section>
      )}
      {!loading && activeTab === "Bank Accounts" && (
        <section className="surface-panel overflow-hidden">
          {bankAccounts.length ? (
            <BankAccountsTable
              accounts={bankAccounts}
              onSelect={(account) => navigate(`/finance/bank-accounts/${account.id}`)}
              onEdit={(account) => navigate(`/finance/bank-accounts/${account.id}/edit`)}
            />
          ) : (
            <EmptyState>No bank accounts added yet.</EmptyState>
          )}
        </section>
      )}
      {!loading && activeTab === "Payroll" && (
        <div className="space-y-6">
          <section className="surface-panel p-6"><PayrollSummary totalCount={entries.length} base={payrollTotals.base} bonusAndHoliday={payrollTotals.bonusAndHoliday} commission={payrollTotals.commission} adjustment={payrollTotals.adjustment} final={payrollTotals.final} currency={currency} paidCount={payrollTotals.paidCount} pendingCount={payrollTotals.pendingCount} paidPct={paidPct} excludedCount={payrollTotals.excludedCount} excludedTotal={payrollTotals.excludedTotal} /></section>
          <section className="surface-panel overflow-hidden">
            <div className="bg-surface-container-high/30 px-6 py-4"><FilterToolbar><SearchInput value={search} onChange={setSearch} placeholder="Search employees..." className="lg:max-w-[380px]" /><FilterSelect value={status} onChange={setStatus} labelText="Status" placeholder="Filter by status"><option value="PENDING">Pending</option><option value="PAID">Paid</option></FilterSelect>{(search || status) && <Button variant="ghost" size="sm" onClick={() => clearSearchParams(["search", "status"])}><Icon className="text-[16px]">filter_alt_off</Icon>Clear filters</Button>}</FilterToolbar></div>
            {selectedEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant/30 bg-primary/5 px-6 py-3 text-sm">
                <span className="mr-2 font-medium text-on-surface">{selectedEntries.length} selected</span>
                <Button variant="secondary" size="sm" disabled={sendingSlips} onClick={() => setConfirmEmailSlips(true)}><Icon className="text-[16px]">mail</Icon>{sendingSlips ? "Sending…" : "Email slips"}</Button>
                <Button variant="secondary" size="sm" disabled={downloadingSlips} onClick={() => downloadSlips(selectedEntries)}><Icon className="text-[16px]">download</Icon>{downloadingSlips ? "Preparing…" : selectedEntries.length === 1 ? "Download PDF" : "Download PDFs (.zip)"}</Button>
                <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}><Icon className="text-[16px]">close</Icon>Clear selection</Button>
              </div>
            )}
            {entries.length ? <PayrollTable entries={visiblePayroll} selectedIds={selectedIds} onToggleSelected={toggleSelected} onToggleAll={toggleAllVisible} onMarkPaid={openMarkPaid} onBackfillBank={openBackfillBank} onPrintSlip={(entry) => window.open(`/finance/payroll/${entry.id}/slip?month=${entry.month}`, "_blank")} onEmailSlip={setEmailTarget} onEdit={(entry) => navigate(`/finance/payroll/${entry.id}/edit?month=${month}`)} onDelete={setConfirmPayroll} /> : <EmptyState>No payroll entries for this month. Generate payroll or add an entry.</EmptyState>}
            {entries.length > 0 && !visiblePayroll.length && <EmptyState>No entries match these filters.</EmptyState>}
            <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant/30 bg-surface-container-highest/20 px-7 py-4 text-sm text-on-surface-variant"><span>Showing {visiblePayroll.length} of {entries.length} employees</span></footer>
          </section>
        </div>
      )}

      <ConfirmDialog open={confirmGenerate} title={`Generate payroll for ${monthLabel}?`} description="This creates a pending payroll entry for every active employee who doesn't already have one this month." confirmLabel="Generate" tone="primary" onConfirm={generate} onCancel={() => setConfirmGenerate(false)} />
      <ConfirmDialog open={confirmEmailSlips} title={`Email ${selectedEntries.length} salary slip${selectedEntries.length === 1 ? "" : "s"} for ${monthLabel}?`} description={`Each selected employee gets their slip as a PDF attachment.${selectedAlreadyEmailed ? ` ${selectedAlreadyEmailed} of them ${selectedAlreadyEmailed === 1 ? "has" : "have"} already been emailed and will get it again.` : ""}`} confirmLabel="Send emails" tone="primary" onConfirm={() => sendSlipEmails(selectedEntries)} onCancel={() => setConfirmEmailSlips(false)} />
      <ConfirmDialog open={emailTarget !== null} title={emailTarget?.slipEmailedAt ? "Resend this salary slip?" : "Email this salary slip?"} description={emailTarget ? `${emailTarget.employeeName}'s ${formatMonth(emailTarget.month)} slip will be emailed to them as a PDF.` : undefined} confirmLabel="Send email" tone="primary" onConfirm={() => emailTarget && sendSlipEmails([emailTarget])} onCancel={() => setEmailTarget(null)} />
      <ConfirmDialog open={confirmPayroll !== null} title="Delete this payroll entry?" description={confirmPayroll ? `The entry for ${confirmPayroll.employeeName} will be permanently removed.` : undefined} confirmLabel="Delete entry" onConfirm={removePayroll} onCancel={() => setConfirmPayroll(null)} />
      <ConfirmDialog open={confirmExpense !== null} title="Delete this expense?" description={confirmExpense ? `"${confirmExpense.title}" will be permanently removed.` : undefined} confirmLabel="Delete expense" onConfirm={removeExpense} onCancel={() => setConfirmExpense(null)} />
      <ConfirmDialog open={confirmMiscIncome !== null} title="Delete this income entry?" description={confirmMiscIncome ? `"${confirmMiscIncome.title}" will be permanently removed.` : undefined} confirmLabel="Delete income" onConfirm={removeMiscIncome} onCancel={() => setConfirmMiscIncome(null)} />

      <FormDialog
        open={payTarget !== null}
        title="Mark payroll as paid"
        description={payTarget ? `Record a bank debit for ${payTarget.employeeName}'s ${payTarget.month} payroll.` : undefined}
        icon="payments"
        submitLabel="Mark paid"
        submittingLabel="Recording…"
        submitting={paySubmitting}
        submitDisabled={!payBankAccountId}
        error={payError}
        onSubmit={submitMarkPaid}
        onClose={() => setPayTarget(null)}
      >
        <div className="grid gap-4">
          <FormField label="Source bank account" hint={payAccount?.excludeFromTotals ? "This salary won't count towards company expenses or net." : undefined}>
            <Select
              value={payBankAccountId}
              onChange={(event) => setPayBankAccountId(Number(event.target.value))}
              required
            >
              <option value="" disabled hidden>Select bank account</option>
              {bankAccounts.map((account) => (
                <option key={account.id} value={account.id}>{bankAccountOptionLabel(account)}</option>
              ))}
            </Select>
          </FormField>
          {payAccount && payAccount.currency !== "PKR" && (
            <FormField label="PKR equivalent">
              <MoneyInput value={payPkrEquivalent} onChange={setPayPkrEquivalent} required />
            </FormField>
          )}
        </div>
      </FormDialog>

      <FormDialog
        open={backfillTarget !== null}
        title="Link to a bank account"
        description={
          backfillTarget
            ? `This entry was marked paid before bank tracking existed. Record the bank debit for ${backfillTarget.employeeName}'s ${backfillTarget.month} payroll now.`
            : undefined
        }
        icon="account_balance"
        submitLabel="Link account"
        submittingLabel="Linking…"
        submitting={backfillSubmitting}
        submitDisabled={!backfillBankAccountId}
        error={backfillError}
        onSubmit={submitBackfillBank}
        onClose={() => setBackfillTarget(null)}
      >
        <div className="grid gap-4">
          <FormField label="Source bank account">
            <Select
              value={backfillBankAccountId}
              onChange={(event) => setBackfillBankAccountId(Number(event.target.value))}
              required
            >
              <option value="" disabled hidden>Select bank account</option>
              {bankAccounts.map((account) => (
                <option key={account.id} value={account.id}>{bankAccountOptionLabel(account)}</option>
              ))}
            </Select>
          </FormField>
          {backfillAccount && backfillAccount.currency !== "PKR" && (
            <FormField label="PKR equivalent">
              <MoneyInput value={backfillPkrEquivalent} onChange={setBackfillPkrEquivalent} required />
            </FormField>
          )}
        </div>
      </FormDialog>
    </div>
  );
}
