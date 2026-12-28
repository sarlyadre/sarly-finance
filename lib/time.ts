/**
 * The household lives in Malaysia but the server runs in UTC, eight hours
 * behind. Use these instead of `new Date()` for anything a person reads as a
 * day, month or hour. That includes client components: they render on the
 * server first.
 */
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kuala_Lumpur",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/**
 * A moment as it reads on a clock in Malaysia: the returned Date's own
 * getHours(), getMonth() and so on (and date-fns) give Malaysian values on any
 * machine. It is for reading and comparing calendar dates, not a true instant:
 * don't send it to a database or an API as a timestamp.
 */
export function malaysiaTime(d: string | Date): Date {
  const at = new Date(d);
  if (isNaN(at.getTime())) return at;
  const p: Record<string, number> = {};
  for (const { type, value } of clock.formatToParts(at)) p[type] = Number(value);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

export function malaysiaNow(): Date {
  return malaysiaTime(new Date());
}

export function greeting(): string {
  const h = malaysiaNow().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
