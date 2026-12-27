import { isOwnMove } from "@/lib/flows";

/** One entry: [date, MYR, text, account, category, kind (0 out, 1 in, 2 move),
 *  supplementary card, not on a statement yet, original amount, currency, sign] */
export type SpaceTxn = [
  string, number, string, string, string, 0 | 1 | 2, 0 | 1, 0 | 1, number, string, 1 | -1
];
export type SpaceData = {
  all: SpaceTxn[];
  cells: Record<string, Record<string, { total: number; n: number }>>;
  income: Record<string, number>;
  list: [string, number, string][];
  loans: {
    name: string; dir: string; status: string; principal: number; left: number;
    inst: number; rate: number; asOf: string | null;
  }[];
  claims: [string, number, string, string][];
  balance: number;
  accounts: number;
  /** For the main bank account: months fully covered by statements, the last
   *  statement date, and the last entry of any kind. */
  cover: { from: string; to: string; upTo: string; last: string } | null;
};

const UNSORTED = "To be confirmed";
const r2 = (v: number) => +v.toFixed(2);
const nextMonth = (m: string) => {
  const [y, n] = m.split("-").map(Number);
  return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`;
};
const prevMonth = (m: string) => {
  const [y, n] = m.split("-").map(Number);
  return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, "0")}`;
};

/** Turns database rows into what the 3D dashboard draws. `today` is yyyy-MM-dd. */
export function buildSpaceData(
  src: { rows: any[]; accounts: any[]; loans: any[]; claims: any[] },
  today: string
): SpaceData {
  const acc = new Map(src.accounts.map((a) => [a.id, a]));
  const cells: SpaceData["cells"] = {};
  const income: SpaceData["income"] = {};
  const all: SpaceTxn[] = [];
  const bank = new Map<string, { n: number; first: string; upTo: string; last: string }>();

  for (const t of src.rows) {
    const a = acc.get(t.account_id);
    const raw = Number(t.amount);
    const v = raw * Number(a?.fx_rate ?? 1);
    const move = isOwnMove(t, a?.type);
    const text = String(t.description ?? "").replace(/\s+/g, " ").trim();
    const m = t.txn_date.slice(0, 7);
    let cat: string = t.category ?? "Other";
    if (move) cat = "Transfer";
    else if (v >= 0) { if (cat === "Transfer") cat = "Income"; }
    else if (cat === "Income" || cat === "Other") cat = UNSORTED;

    all.push([
      t.txn_date, r2(Math.abs(v)), text, a?.name ?? "", cat,
      move ? 2 : v >= 0 ? 1 : 0,
      t.cardholder === "Supplementary" ? 1 : 0,
      t.source === "alert" ? 1 : 0,
      Math.abs(raw), a?.currency ?? "MYR", v < 0 ? -1 : 1,
    ]);
    if (!move) {
      if (v >= 0) income[m] = (income[m] ?? 0) + v;
      else {
        const c = ((cells[m] ??= {})[cat] ??= { total: 0, n: 0 });
        c.total -= v;
        c.n++;
      }
    }
    if (a?.type === "bank" || a?.type === "savings") {
      const b = bank.get(a.id) ?? { n: 0, first: "", upTo: "", last: "" };
      bank.set(a.id, b);
      if (t.txn_date > b.last) b.last = t.txn_date;
      if (t.source === "ingest" || t.source === "import") {
        b.n++;
        if (!b.first || t.txn_date < b.first) b.first = t.txn_date;
        if (t.txn_date > b.upTo) b.upTo = t.txn_date;
      }
    }
  }

  // Every month up to this one gets a place, even with nothing in it yet.
  const keys = [...Object.keys(cells), ...Object.keys(income)].sort();
  if (keys.length)
    for (let m = keys[0], end = today.slice(0, 7); m <= end || m <= keys[keys.length - 1]; m = nextMonth(m)) cells[m] ??= {};
  for (const m in cells) for (const c in cells[m]) cells[m][c].total = r2(cells[m][c].total);
  for (const m in income) income[m] = r2(income[m]);

  let cover: SpaceData["cover"] = null;
  const main = Array.from(bank.values()).sort((x, y) => y.n - x.n)[0];
  if (main?.n) {
    const { first, upTo, last } = main;
    const from = Number(first.slice(8)) <= 7 ? first.slice(0, 7) : nextMonth(first.slice(0, 7));
    const to = Number(upTo.slice(8)) >= 25 ? upTo.slice(0, 7) : prevMonth(upTo.slice(0, 7));
    if (from <= to) cover = { from, to, upTo, last };
  }

  const myr = (a: any) => Number(a.balance) * Number(a.fx_rate ?? 1);
  return {
    all, cells, income, cover,
    list: src.accounts
      .map((a): [string, number, string] => [a.name, r2(myr(a)), a.type])
      .sort((a, b) => b[1] - a[1]),
    balance: r2(src.accounts.reduce((s, a) => s + myr(a), 0)),
    accounts: src.accounts.length,
    loans: src.loans.map((l) => {
      const paid = l.loan_payments ?? [];
      return {
        name: l.name, dir: l.direction, status: l.status,
        principal: Number(l.principal), inst: Number(l.installment), rate: Number(l.interest_rate),
        left: r2(Math.max(0, Number(l.principal) - paid.reduce((s: number, p: any) => s + Number(p.amount), 0))),
        asOf: paid.map((p: any) => p.paid_date).sort().at(-1) ?? null,
      };
    }),
    claims: src.claims
      .filter((c) => c.status !== "paid" && c.status !== "rejected")
      .map((c) => [c.title, Number(c.amount), c.status, c.claim_date]),
  };
}
