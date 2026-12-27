import { redirect } from "next/navigation";
import type { createClient } from "@/lib/supabase/server";

/** Signed-in household member, or off to the right page. */
export async function requireHousehold(supabase: ReturnType<typeof createClient>) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: member, error } = await supabase.rpc("is_household");
  if (error) throw error;
  if (!member) redirect("/no-access");
  return user;
}
