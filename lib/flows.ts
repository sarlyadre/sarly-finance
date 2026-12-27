// What counts as money in, money out, or just a move between own accounts.

/** Salary, professional fees and claims paid by the company. The bank words
 *  them like transfers ("CR PYMT", "FUND TRANSFER TO A/"), but they are income. */
export function isIncomingPay(description: string, amount: number): boolean {
  return (
    amount > 0 &&
    (/CMS\s*-\s*CR\s*PYMT/i.test(description) ||
      /SARLY ADRE SARKUM A\b/i.test(description))
  );
}

/** Card payments, top-ups, conversions and other moves between own accounts. */
export function isOwnMove(
  t: { description?: string | null; category?: string | null; amount: number | string },
  accountType?: string | null
): boolean {
  const d = t.description ?? "";
  if (accountType !== "card" && isIncomingPay(d, Number(t.amount))) return false;
  return (
    t.category === "Transfer" ||
    /^Converted .* to /i.test(d) ||
    /\bown own\b/i.test(d) ||
    /SARLY ADRE BIN SARK\* ?Own\b/i.test(d)
  );
}
