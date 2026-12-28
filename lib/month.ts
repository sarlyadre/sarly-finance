import { endOfMonth, format, startOfMonth } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Transaction } from "@/lib/types";

/**
 * Every transaction dated in ref's month. Pages through all of them, as
 * Supabase caps a select at 1,000. Throws rather than return part of a month.
 */
export async function monthTransactions(
  supabase: SupabaseClient,
  ref: Date
): Promise<Transaction[]> {
  const PAGE = 1000;
  const out: Transaction[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("transactions")
      .select("*")
      .gte("txn_date", format(startOfMonth(ref), "yyyy-MM-dd"))
      .lte("txn_date", format(endOfMonth(ref), "yyyy-MM-dd"))
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data as Transaction[]));
    if (data.length < PAGE) return out;
  }
}
