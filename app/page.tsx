import type { Viewport } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireHousehold } from "@/lib/auth";
import { getSpaceData } from "@/lib/data";
import { SpaceDashboard } from "@/components/space/SpaceDashboard";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#03040b",
};

export default async function HomePage() {
  await requireHousehold(createClient());
  const data = await getSpaceData().catch((e) => {
    console.error("3D dashboard data failed:", e?.message ?? e);
    return null;
  });
  // Nothing spent yet means nothing to draw.
  const drawable = data && Object.values(data.cells).some((m) => Object.keys(m).length);
  if (!drawable) redirect("/simple");
  return <SpaceDashboard data={data} />;
}
