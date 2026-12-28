// "Cost analysis" must see the whole month, however busy. Uses the real Supabase
// client against a stand-in for its REST API, which returns at most 1,000 rows.
process.env.TZ = "UTC";
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { monthTransactions } from "../lib/month.ts";
import { spendingByCategory } from "../lib/compute.ts";

type Row = Record<string, any>;
const JAN = new Date(2027, 0, 15);

const rows = (n: number, txn_date: string, amount = -1): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${txn_date}-${String(i).padStart(5, "0")}`,
    txn_date,
    amount,
    category: "Food",
    description: "made up",
    account_id: null,
  }));

function standIn(table: Row[], failFrom = Infinity) {
  const rest: typeof fetch = async (input) => {
    const q = new URL(String(input)).searchParams;
    const offset = Number(q.get("offset") ?? 0);
    if (offset >= failFrom)
      return Response.json({ message: "stand-in failure" }, { status: 500 });
    let out = table;
    for (const f of q.getAll("txn_date")) {
      const [op, day] = f.split(".");
      if (op === "gte") out = out.filter((r) => r.txn_date >= day);
      else if (op === "lte") out = out.filter((r) => r.txn_date <= day);
      else if (op === "lt") out = out.filter((r) => r.txn_date < day);
      else throw new Error(`stand-in does not know ${f}`);
    }
    const [key, dir] = (q.get("order") ?? "").split(",")[0].split(".");
    if (key) out = [...out].sort((a, b) => (a[key] < b[key] ? -1 : 1) * (dir === "desc" ? -1 : 1));
    const limit = Math.min(1000, Number(q.get("limit") ?? 1000));
    return Response.json(out.slice(offset, offset + limit));
  };
  return createClient("http://stand-in.test", "made-up-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: rest },
  });
}

test("a month of more than 1,000 rows is read in full", async () => {
  const db = standIn([...rows(1200, "2027-01-02"), ...rows(1300, "2027-01-20")]);
  const got = await monthTransactions(db, JAN);
  assert.equal(new Set(got.map((t) => t.id)).size, 2500);
  assert.equal(spendingByCategory(got, JAN).total, 2500);
});

test("only this month is read, first and last day included", async () => {
  const db = standIn([
    ...rows(1, "2026-12-31"),
    ...rows(1, "2027-01-01"),
    ...rows(1, "2027-01-31"),
    ...rows(1, "2027-02-01"),
  ]);
  const got = await monthTransactions(db, JAN);
  assert.deepEqual(got.map((t) => t.txn_date).sort(), ["2027-01-01", "2027-01-31"]);
});

test("a failed page is an error, not a smaller total", async () => {
  await assert.rejects(monthTransactions(standIn(rows(1500, "2027-01-02"), 1000), JAN));
});
