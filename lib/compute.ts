import {
  addMonths,
  addWeeks,
  addYears,
  parseISO,
  differenceInCalendarDays,
  format,
  getDaysInMonth,
  isSameMonth,
} from "date-fns";
import type {
  Transaction,
  Commitment,
  Claim,
  Account,
  Service,
  UsageLog,
  Loan,
  LoanPayment,
} from "@/lib/types";
import { isOwnMove } from "@/lib/flows";
import { malaysiaNow } from "@/lib/time";

/** An account's balance expressed in MYR (native balance × fx rate). */
export function accountMYR(a: Account): number {
  return Number(a.balance) * Number(a.fx_rate ?? 1);
}

export function totalBalance(accounts: Account[]): number {
  return accounts.reduce((s, a) => s + accountMYR(a), 0);
}

/** Spending per category in one month, in MYR. */
export function spendingByCategory(
  txns: Transaction[],
  ref = malaysiaNow(),
  accounts: Account[] = []
) {
  const acc = new Map(accounts.map((a) => [a.id, a]));
  const map = new Map<string, number>();
  let total = 0;
  for (const t of txns) {
    const a = t.account_id ? acc.get(t.account_id) : undefined;
    if (t.amount >= 0 || isOwnMove(t, a?.type)) continue;
    const d = parseISO(t.txn_date);
    if (!isSameMonth(d, ref)) continue;
    const amt = Math.abs(Number(t.amount)) * Number(a?.fx_rate ?? 1);
    const cat = t.category || "Other";
    map.set(cat, (map.get(cat) ?? 0) + amt);
    total += amt;
  }
  return {
    total,
    rows: Array.from(map.entries())
      .map(([category, amount]) => ({
        category,
        amount,
        pct: total ? Math.round((amount / total) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount),
  };
}

/** The due day in ref's month, or that month's last day when it is shorter. */
export function dueInMonth(ref: Date, dueDay: number): Date {
  const day = Math.min(dueDay, getDaysInMonth(ref));
  return new Date(ref.getFullYear(), ref.getMonth(), day);
}

/** Compute the next due date for a commitment (falls back to due_day). */
export function nextDueDate(c: Commitment): Date | null {
  if (c.next_due) return parseISO(c.next_due);
  if (c.frequency === "monthly" && c.due_day)
    return dueInMonth(malaysiaNow(), c.due_day);
  return null;
}

export function daysUntil(date: Date | null): number | null {
  if (!date) return null;
  return differenceInCalendarDays(date, malaysiaNow());
}

/** Overdue starts the day after the due date, not on it. */
export function isOverdue(due: Date | null): boolean {
  const days = daysUntil(due);
  return days !== null && days < 0;
}

/** First due date to store for a new commitment (yyyy-MM-dd). */
export function firstDueISO(d: Partial<Commitment>): string | null {
  if (d.frequency === "monthly" && d.due_day) {
    const now = malaysiaNow();
    const day = Number(d.due_day);
    let due = dueInMonth(now, day);
    if (isOverdue(due)) due = dueInMonth(addMonths(now, 1), day);
    return format(due, "yyyy-MM-dd");
  }
  return d.next_due ?? null;
}

/** Due date to store once the current one is paid (yyyy-MM-dd). */
export function dueAfterPayment(c: Commitment): string | null {
  const base = nextDueDate(c) ?? malaysiaNow();
  let next: Date | null = null;
  if (c.frequency === "monthly")
    // From due_day, not the last date: after 28 Feb a 31st bill is due 31 Mar.
    next = dueInMonth(addMonths(base, 1), c.due_day || base.getDate());
  else if (c.frequency === "weekly") next = addWeeks(base, 1);
  else if (c.frequency === "yearly") next = addYears(base, 1);
  return next ? format(next, "yyyy-MM-dd") : null;
}

export function upcomingCommitments(commitments: Commitment[]) {
  return commitments
    .filter((c) => c.is_active)
    .map((c) => {
      const due = nextDueDate(c);
      return { commitment: c, due, days: daysUntil(due) };
    })
    .filter((x) => x.due !== null)
    .sort((a, b) => (a.due!.getTime() - b.due!.getTime()));
}

export function currentPeriodLabel(ref = malaysiaNow()): string {
  return format(ref, "MMM yyyy");
}

/** Normalised monthly cost of a service's fixed subscription fee. */
export function monthlyCost(s: Service): number {
  const c = Number(s.cost) || 0;
  if (s.status === "cancelled") return 0;
  switch (s.cycle) {
    case "monthly":
      return c;
    case "yearly":
      return c / 12;
    case "weekly":
      return (c * 52) / 12;
    default:
      return 0; // usage-based handled via usage logs
  }
}

/** Usage (amount + cost) logged for a service in the current period. */
export function periodUsage(
  serviceId: string,
  logs: UsageLog[],
  period = currentPeriodLabel()
) {
  return logs
    .filter((l) => l.service_id === serviceId && l.period_label === period)
    .reduce(
      (acc, l) => ({
        amount: acc.amount + Number(l.amount),
        cost: acc.cost + Number(l.cost),
      }),
      { amount: 0, cost: 0 }
    );
}

export function servicesSummary(services: Service[], logs: UsageLog[]) {
  const active = services.filter((s) => s.status !== "cancelled");
  const period = currentPeriodLabel();

  const fixedMonthly = active.reduce((s, svc) => s + monthlyCost(svc), 0);
  const meteredMonthly = active
    .filter((s) => s.is_metered)
    .reduce((sum, s) => sum + periodUsage(s.id, logs, period).cost, 0);

  const monthlyTotal = fixedMonthly + meteredMonthly;

  const aiServices = active.filter((s) => s.category === "AI" || s.is_metered);
  const aiCost = aiServices.reduce(
    (sum, s) => sum + periodUsage(s.id, logs, period).cost + monthlyCost(s),
    0
  );
  const aiTokens = active
    .filter((s) => s.is_metered)
    .reduce((sum, s) => sum + periodUsage(s.id, logs, period).amount, 0);

  const renewals = active
    .filter((s) => s.renewal_date)
    .map((s) => ({
      service: s,
      due: parseISO(s.renewal_date!),
      days: daysUntil(parseISO(s.renewal_date!)),
    }))
    .sort((a, b) => a.due.getTime() - b.due.getTime());

  return {
    monthlyTotal,
    annualTotal: monthlyTotal * 12,
    activeCount: active.length,
    aiCost,
    aiTokens,
    renewals,
  };
}

// ---- Loans ----
export function loanPaid(loanId: string, payments: LoanPayment[]): number {
  return payments
    .filter((p) => p.loan_id === loanId)
    .reduce((s, p) => s + Number(p.amount), 0);
}

export function loanOutstanding(loan: Loan, payments: LoanPayment[]): number {
  return Math.max(0, Number(loan.principal) - loanPaid(loan.id, payments));
}

export function loanProgress(loan: Loan, payments: LoanPayment[]): number {
  const p = Number(loan.principal);
  if (p <= 0) return 0;
  return Math.min(1, loanPaid(loan.id, payments) / p);
}

export function loansSummary(loans: Loan[], payments: LoanPayment[]) {
  const active = loans.filter((l) => l.status !== "paid");
  let owe = 0; // you owe (borrowed)
  let owed = 0; // owed to you (lent)
  for (const l of active) {
    const out = loanOutstanding(l, payments);
    if (l.direction === "borrowed") owe += out;
    else owed += out;
  }
  const nextDue = active
    .filter((l) => l.next_due && loanOutstanding(l, payments) > 0)
    .map((l) => ({ loan: l, due: parseISO(l.next_due!), days: daysUntil(parseISO(l.next_due!)) }))
    .sort((a, b) => a.due.getTime() - b.due.getTime());
  return { owe, owed, net: owed - owe, count: active.length, nextDue };
}

export function claimTotals(claims: Claim[]) {
  const by = (pred: (c: Claim) => boolean) =>
    claims.filter(pred).reduce((s, c) => s + Number(c.amount), 0);

  const outstanding = by((c) => c.status !== "paid" && c.status !== "rejected");
  const submitted = by((c) => c.status === "submitted");
  const approved = by((c) => c.status === "approved");
  const paid = by((c) => c.status === "paid");
  return { outstanding, submitted, approved, paid, count: claims.length };
}
