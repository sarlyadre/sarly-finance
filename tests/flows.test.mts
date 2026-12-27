import test from "node:test";
import assert from "node:assert/strict";
import { isOwnMove } from "../lib/flows.ts";
import { buildSpaceData } from "../lib/space-data.ts";
import { guessCategory } from "../lib/parse/statement.ts";
import { spendingByCategory } from "../lib/compute.ts";

const SAL = "CMS - CR PYMT MARS SOME EMPLOYER S L1 SALARY JUNE", CLAIM = "FUND TRANSFER TO A/ SARLY ADRE SARKUM A* Medical claim";

test("salary and claims are income, even when filed as Transfer", () => {
  for (const d of [SAL, CLAIM]) assert.equal(isOwnMove({ description: d, category: "Transfer", amount: 100 }, "bank"), false);
});
test("money going out to the company, card payments and own transfers stay moves", () => {
  assert.equal(isOwnMove({ description: CLAIM, category: "Transfer", amount: -100 }, "bank"), true);
  assert.equal(isOwnMove({ description: "PYMT@MAYBANKUCOM", category: "Transfer", amount: 500 }, "card"), true);
  assert.equal(isOwnMove({ description: "TRANSFER FROM A/C SARLY ADRE BIN SARK* Own Own", category: "Other", amount: -11000 }, "savings"), true);
  assert.equal(isOwnMove({ description: "Converted 1000 MYR to 200 EUR", category: "Other", amount: -1000 }, "fintech"), true);
});
test("new imports are filed correctly", () => {
  assert.equal(guessCategory(SAL, 5000), "Income");
  assert.equal(guessCategory(CLAIM, 5000), "Income");
  assert.equal(guessCategory(CLAIM, -5000), "Transfer");
  assert.equal(guessCategory("PYMT@MAYBANKUCOM", 500), "Transfer");
  assert.equal(guessCategory("PYMT@MAYBANKUCOM"), "Transfer");
});

const accounts = [
  { id: "b", name: "Bank", type: "bank", balance: 1000, currency: "MYR", fx_rate: 1 },
  { id: "t", name: "Wise THB", type: "fintech", balance: 100, currency: "THB", fx_rate: 0.13 },
];
const row = (account_id: string, txn_date: string, amount: number, category: string | null, description = "x", source = "ingest") => ({ account_id, txn_date, amount, category, description, source, cardholder: null });
const build = (rows: any[], today = "2026-12-28", extra = {}) => buildSpaceData({ rows, accounts, loans: [], claims: [], ...extra }, today);

test("foreign money is converted to ringgit", () => {
  const d = build([row("t", "2026-12-10", -1000, "Shopping")]);
  assert.equal(d.cells["2026-12"].Shopping.total, 130);
  assert.equal(d.all[0][8], 1000);
  assert.equal(d.balance, 1013);
  const s = spendingByCategory([row("t", "2026-12-10", -1000, "Shopping")] as any, new Date(2026, 11, 28), accounts as any);
  assert.equal(s.total, 130);
});
test("months with nothing in them still get a place, up to today", () => {
  const d = build([row("b", "2026-10-03", -5, "Travel")], "2027-01-01");
  assert.deepEqual(Object.keys(d.cells).sort(), ["2026-10", "2026-11", "2026-12", "2027-01"]);
});
test("full months come from statements, not alerts", () => {
  const rows = [row("b", "2026-06-02", -5, "Travel"), row("b", "2026-10-31", -5, "Travel"), row("b", "2026-11-17", -5, "Travel", "x", "alert")];
  assert.deepEqual(build(rows).cover, { from: "2026-06", to: "2026-10", upTo: "2026-10-31", last: "2026-11-17" });
  assert.equal(build([row("t", "2026-12-10", -1, "Travel", "x", "wise")]).cover, null);
});
test("no data and missing fields do not crash", () => {
  assert.deepEqual(build([]).cells, {});
  assert.equal(build([row("gone", "2026-12-01", -5, null, null as any)]).cells["2026-12"]["To be confirmed"].total, 5);
});
test("open claims only", () => {
  const claims = [{ title: "a", amount: 10, status: "submitted", claim_date: "2026-12-01" }, { title: "b", amount: 20, status: "paid", claim_date: "2026-12-01" }];
  assert.equal(build([], undefined, { claims }).claims.length, 1);
});
