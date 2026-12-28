// Due dates by the Malaysian calendar, on a UTC server and on a Malaysian phone.
process.env.TZ = "UTC";
import test, { mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { format, parseISO } from "date-fns";
import {
  nextDueDate,
  firstDueISO,
  dueAfterPayment,
  isOverdue,
} from "../lib/compute.ts";

const at = (iso: string) => mock.timers.setTime(new Date(iso).getTime());
const iso = (d: Date | null) => d && format(d, "yyyy-MM-dd");
const bill = (over: object) =>
  ({ id: "c", is_active: true, frequency: "monthly", due_day: null, next_due: null, ...over }) as any;

beforeEach(() => {
  process.env.TZ = "UTC";
  mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-15T14:00:00+08:00") });
});
afterEach(() => mock.timers.reset());

test("a bill due today is not overdue at any hour; tomorrow it is", () => {
  for (const tz of ["UTC", "Asia/Kuala_Lumpur"]) {
    process.env.TZ = tz;
    const localDue = parseISO("2027-01-15");
    for (const time of ["00:00:00", "00:00:01", "14:00:00", "23:59:59"]) {
      at(`2027-01-15T${time}+08:00`);
      assert.equal(isOverdue(localDue), false, `${tz} ${time}`);
    }
    at("2027-01-16T00:00:00+08:00");
    assert.equal(isOverdue(localDue), true, tz);
  }
  assert.equal(isOverdue(null), false);
});

test("a monthly bill added on its due day is due today", () => {
  assert.equal(firstDueISO(bill({ due_day: 15 })), "2027-01-15");
});

test("a monthly bill added after its due day is first due next month", () => {
  assert.equal(firstDueISO(bill({ due_day: 14 })), "2027-02-14");
  assert.equal(firstDueISO(bill({ due_day: 16 })), "2027-01-16");
});

test("a new bill due on the 29th to 31st keeps its day", () => {
  assert.equal(firstDueISO(bill({ due_day: 31 })), "2027-01-31");
  assert.equal(firstDueISO(bill({ due_day: 29 })), "2027-01-29");
});

test("a new bill due on the 31st falls on the last day of a shorter month", () => {
  at("2027-02-10T09:00:00+08:00");
  assert.equal(firstDueISO(bill({ due_day: 31 })), "2027-02-28");
  at("2028-02-10T09:00:00+08:00"); // leap year
  assert.equal(firstDueISO(bill({ due_day: 31 })), "2028-02-29");
  at("2027-02-28T09:00:00+08:00"); // the last day itself is still today
  assert.equal(firstDueISO(bill({ due_day: 31 })), "2027-02-28");
});

test("a new bill that has passed this month uses next month's length", () => {
  at("2027-01-31T09:00:00+08:00");
  assert.equal(firstDueISO(bill({ due_day: 30 })), "2027-02-28");
  at("2027-12-31T09:00:00+08:00"); // over the year end
  assert.equal(firstDueISO(bill({ due_day: 30 })), "2028-01-30");
});

test("a non-monthly bill keeps the date that was typed", () => {
  assert.equal(firstDueISO(bill({ frequency: "yearly", due_day: 1, next_due: "2027-06-30" })), "2027-06-30");
  assert.equal(firstDueISO(bill({ frequency: "once", due_day: 1 })), null);
});

test("paying a bill due on the 31st keeps the 31st after February", () => {
  let next_due: string | null = "2027-01-31";
  const seen = [];
  for (let i = 0; i < 4; i++) {
    next_due = dueAfterPayment(bill({ due_day: 31, next_due }));
    seen.push(next_due);
  }
  assert.deepEqual(seen, ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
});

test("paying moves a bill once saved as the 28th back to its real day", () => {
  assert.equal(dueAfterPayment(bill({ due_day: 30, next_due: "2027-03-28" })), "2027-04-30");
});

test("paying a monthly bill with no due day moves it on by a month", () => {
  assert.equal(dueAfterPayment(bill({ next_due: "2027-01-10" })), "2027-02-10");
});

test("weekly, yearly and one-off bills advance by their own step", () => {
  const next = (frequency: string) => dueAfterPayment(bill({ frequency, due_day: 1, next_due: "2027-01-15" }));
  assert.equal(next("weekly"), "2027-01-22");
  assert.equal(next("yearly"), "2028-01-15");
  assert.equal(next("once"), null);
});

test("with only a due day, a short month ends the bill on its last day", () => {
  at("2027-02-10T09:00:00+08:00");
  for (const due_day of [29, 30, 31]) assert.equal(iso(nextDueDate(bill({ due_day }))), "2027-02-28");
  at("2027-04-10T09:00:00+08:00");
  assert.equal(iso(nextDueDate(bill({ due_day: 31 }))), "2027-04-30");
  at("2027-03-10T09:00:00+08:00");
  assert.equal(iso(nextDueDate(bill({ due_day: 31 }))), "2027-03-31");
});

test("with only a due day, one already passed this month still shows this month", () => {
  assert.equal(iso(nextDueDate(bill({ due_day: 5 }))), "2027-01-05");
});
