// The server (Vercel) runs in UTC. These pin the clock to a moment when Malaysia
// is already in a new day, month and year but UTC is not.
process.env.TZ = "UTC";
import test, { mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { format } from "date-fns";
import { malaysiaNow, malaysiaTime, greeting } from "../lib/time.ts";
import { todayISO, fmtDate } from "../lib/format.ts";
import {
  spendingByCategory,
  nextDueDate,
  daysUntil,
  upcomingCommitments,
  currentPeriodLabel,
  servicesSummary,
  loansSummary,
} from "../lib/compute.ts";

const NEW_YEAR = "2027-01-01T00:30:00+08:00"; // still 31 Dec 2026, 16:30 in UTC
const at = (iso: string) => mock.timers.setTime(new Date(iso).getTime());
const iso = (d: Date | null) => d && format(d, "yyyy-MM-dd");

beforeEach(() => {
  process.env.TZ = "UTC";
  mock.timers.enable({ apis: ["Date"], now: new Date(NEW_YEAR) });
});
afterEach(() => mock.timers.reset());

test("the test clock really is a UTC server still in 2026", () => {
  assert.equal(new Date().getFullYear(), 2026);
  assert.equal(new Date().getHours(), 16);
});

test("today is 1 January 2027", () => {
  assert.equal(todayISO(), "2027-01-01");
  assert.equal(format(malaysiaNow(), "yyyy-MM-dd HH:mm:ss"), "2027-01-01 00:30:00");
  assert.equal(fmtDate(malaysiaNow(), "MMMM yyyy"), "January 2027");
});

test("the answer does not depend on the machine's own time zone", () => {
  for (const tz of ["UTC", "Asia/Kuala_Lumpur", "America/Los_Angeles", "Pacific/Auckland"]) {
    process.env.TZ = tz;
    assert.equal(todayISO(), "2027-01-01", tz);
    assert.equal(malaysiaNow().getHours(), 0, tz);
    assert.equal(currentPeriodLabel(), "Jan 2027", tz);
  }
});

test("the day turns over at midnight in Malaysia, not at 8 am", () => {
  at("2026-12-31T23:59:59+08:00");
  assert.equal(todayISO(), "2026-12-31");
  at("2027-01-01T00:00:00+08:00");
  assert.equal(todayISO(), "2027-01-01");
  at("2027-01-01T08:00:00+08:00");
  assert.equal(todayISO(), "2027-01-01");
});

test("a stored timestamp shows its Malaysian date", () => {
  assert.equal(fmtDate(malaysiaTime("2026-12-31T16:30:00+00:00")), "01 Jan 2027");
});
test("a missing or broken timestamp shows blank instead of crashing", () => {
  assert.equal(fmtDate(malaysiaTime("")), "");
});

test("greeting follows the Malaysian clock", () => {
  const cases: [string, string][] = [
    ["00:30", "Good morning"],
    ["06:00", "Good morning"], // the reported bug: this said "Good evening"
    ["11:59", "Good morning"],
    ["12:00", "Good afternoon"],
    ["17:59", "Good afternoon"],
    ["18:00", "Good evening"],
  ];
  for (const [time, want] of cases) {
    at(`2027-01-01T${time}:00+08:00`);
    assert.equal(greeting(), want, time);
  }
});

test("this month's spending is January's, not December's", () => {
  const t = (txn_date: string, amount: number) => ({ account_id: null, txn_date, amount, category: "Food", description: "x" });
  const s = spendingByCategory([t("2026-12-31", -50), t("2027-01-01", -20)] as any);
  assert.equal(s.total, 20);
});

test("period label is the new month", () => {
  assert.equal(currentPeriodLabel(), "Jan 2027");
});

const bill = (over: object) => ({ id: "c", is_active: true, frequency: "monthly", due_day: null, next_due: null, ...over }) as any;

test("a monthly bill falls due in the new month", () => {
  assert.equal(iso(nextDueDate(bill({ due_day: 5 }))), "2027-01-05");
});

test("days until due count from the Malaysian day", () => {
  assert.equal(daysUntil(nextDueDate(bill({ next_due: "2027-01-01" }))), 0);
  assert.equal(daysUntil(nextDueDate(bill({ next_due: "2027-01-02" }))), 1);
  assert.equal(daysUntil(nextDueDate(bill({ next_due: "2026-12-31" }))), -1);
  assert.deepEqual(
    upcomingCommitments([bill({ due_day: 5 }), bill({ next_due: "2026-12-31" })]).map((x) => x.days),
    [-1, 4]
  );
});

test("services use the new month's usage and count renewals from today", () => {
  const svc = { id: "s", status: "active", cycle: "usage", cost: 0, is_metered: true, category: "AI", renewal_date: "2027-01-01" };
  const log = (period_label: string, cost: number) => ({ service_id: "s", period_label, amount: 1, cost });
  const s = servicesSummary([svc] as any, [log("Dec 2026", 90), log("Jan 2027", 7)] as any);
  assert.equal(s.monthlyTotal, 7);
  assert.equal(s.renewals[0].days, 0);
});

test("loan due today is due today", () => {
  const loan = { id: "l", principal: 100, direction: "borrowed", status: "active", next_due: "2027-01-01" };
  assert.equal(loansSummary([loan] as any, []).nextDue[0].days, 0);
});
