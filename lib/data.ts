import { createClient } from "@/lib/supabase/server";
import type {
  Account,
  Transaction,
  Commitment,
  CommitmentPayment,
  Claim,
  Service,
  UsageLog,
  Statement,
  Loan,
  LoanPayment,
} from "@/lib/types";
import { isOwnMove } from "@/lib/flows";
import { buildSpaceData, type SpaceData } from "@/lib/space-data";
import { todayISO } from "@/lib/format";
import { monthTransactions } from "@/lib/month";

export async function getAccounts(): Promise<Account[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("accounts")
    .select("*")
    .order("created_at", { ascending: true });
  return (data as Account[]) ?? [];
}

export async function getTransactions(limit = 500): Promise<Transaction[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("transactions")
    .select("*")
    .order("txn_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data as Transaction[]) ?? [];
}

/** Every transaction in ref's month, however many there are. */
export async function getMonthTransactions(ref: Date): Promise<Transaction[]> {
  return monthTransactions(createClient(), ref);
}

export type DailyFlow = { income: number; expense: number };

/**
 * Income and spending per day (yyyy-MM-dd) across the whole history, for the
 * dashboard chart. Transfers between own accounts (card payments, top-ups)
 * are neither. In MYR. Pages through every row: Supabase caps a select at 1,000.
 */
export async function getDailyFlows(): Promise<Record<string, DailyFlow>> {
  const supabase = createClient();
  const out: Record<string, DailyFlow> = {};
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("transactions")
      .select("txn_date, amount, category, description, accounts(type, fx_rate)")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error; // half a history would show wrong totals
    for (const t of data) {
      const a = t.accounts as unknown as { type: string; fx_rate: number } | null;
      if (isOwnMove(t, a?.type)) continue;
      const d = (out[t.txn_date] ??= { income: 0, expense: 0 });
      const amt = Number(t.amount) * Number(a?.fx_rate ?? 1);
      if (amt >= 0) d.income += amt;
      else d.expense += -amt;
    }
    if (data.length < PAGE) break;
  }
  return out;
}

/** Everything the 3D dashboard draws. Throws rather than show partial money. */
export async function getSpaceData(): Promise<SpaceData> {
  const supabase = createClient();
  const PAGE = 1000;
  const txns = async () => {
    const page = (from: number, count = false) =>
      supabase
        .from("transactions")
        .select(
          "txn_date, amount, description, category, cardholder, account_id, source",
          count ? { count: "exact" } : undefined
        )
        .order("id")
        .range(from, from + PAGE - 1);
    const first = await page(0, true);
    if (first.error) throw first.error;
    if (first.count === null) throw new Error("Transactions could not be counted.");
    const total = first.count;
    const rest = await Promise.all(
      Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) =>
        page((i + 1) * PAGE)
      )
    );
    const rows: any[] = [...(first.data ?? [])];
    for (const r of rest) {
      if (r.error) throw r.error;
      rows.push(...(r.data ?? []));
    }
    if (rows.length < total) throw new Error("Transactions came back incomplete.");
    return rows;
  };
  const [rows, accounts, loans, claims] = await Promise.all([
    txns(),
    supabase.from("accounts").select("id, name, type, balance, currency, fx_rate"),
    supabase
      .from("loans")
      .select("name, principal, direction, status, installment, interest_rate, loan_payments(amount, paid_date)"),
    supabase.from("claims").select("title, amount, status, claim_date"),
  ]);
  for (const r of [accounts, loans, claims]) if (r.error) throw r.error;
  return buildSpaceData(
    { rows, accounts: accounts.data!, loans: loans.data!, claims: claims.data! },
    todayISO()
  );
}

export async function getCommitments(): Promise<Commitment[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("commitments")
    .select("*")
    .order("next_due", { ascending: true, nullsFirst: false });
  return (data as Commitment[]) ?? [];
}

export async function getCommitmentPayments(): Promise<CommitmentPayment[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("commitment_payments")
    .select("*")
    .order("paid_date", { ascending: false });
  return (data as CommitmentPayment[]) ?? [];
}

export async function getClaims(): Promise<Claim[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("claims")
    .select("*")
    .order("claim_date", { ascending: false });
  return (data as Claim[]) ?? [];
}

export async function getServices(): Promise<Service[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("services")
    .select("*")
    .order("renewal_date", { ascending: true, nullsFirst: false });
  return (data as Service[]) ?? [];
}

export async function getUsageLogs(): Promise<UsageLog[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("usage_logs")
    .select("*")
    .order("logged_at", { ascending: false });
  return (data as UsageLog[]) ?? [];
}

export async function getStatements(): Promise<Statement[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("statements")
    .select("*")
    .order("imported_at", { ascending: false });
  return (data as Statement[]) ?? [];
}

export async function getLoans(): Promise<Loan[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("loans")
    .select("*")
    .order("created_at", { ascending: true });
  return (data as Loan[]) ?? [];
}

export async function getLoanPayments(): Promise<LoanPayment[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("loan_payments")
    .select("*")
    .order("paid_date", { ascending: false });
  return (data as LoanPayment[]) ?? [];
}
