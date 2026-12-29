"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import "@fontsource/chakra-petch/latin-500.css";
import "@fontsource/chakra-petch/latin-700.css";
import "@fontsource/share-tech-mono/latin-400.css";
import type { SpaceData } from "@/lib/space-data";

const PAGES = [
  { href: "/transactions", label: "Transactions", note: "Search and sort" },
  { href: "/statements", label: "Statements", note: "Import new ones" },
  { href: "/claims", label: "Claims", note: "Money to get back" },
  { href: "/commitments", label: "Commitments", note: "Bills coming up" },
  { href: "/monthly", label: "Monthly", note: "This month's checklist" },
  { href: "/loans", label: "Loans", note: "What is owed" },
  { href: "/accounts", label: "Accounts", note: "Balances" },
  { href: "/services", label: "Services", note: "Subscriptions and AI" },
  { href: "/simple", label: "Simple view", note: "The flat dashboard" },
];

/** Full-screen 3D dashboard. Everything visible is drawn in the scene; the
 *  links below are for keyboards and screen readers. */
export function SpaceDashboard({ data }: { data: SpaceData }) {
  const host = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    let gone = false;
    let stop: (() => void) | undefined;
    const fail = (e: unknown) => {
      if (gone) return;
      console.error("3D view could not start:", e);
      router.replace("/simple");
    };
    import("./space.js")
      .then(({ startSpace }) => {
        if (gone || !host.current) return;
        stop = startSpace(data, host.current, {
          fail,
          flat: () => router.push("/simple"),
          menu: [
            ...PAGES.map((p) => ({ ...p, go: () => router.push(p.href) })),
            { label: "Sign out", note: "On this device", go: () => out.current?.submit() },
          ],
        });
      })
      .catch(fail);
    return () => {
      gone = true;
      stop?.();
    };
  }, [data, router]);

  return (
    <main className="fixed inset-0 z-[70] overflow-hidden bg-[#03040b]">
      <h1 className="sr-only">Your money in 3D</h1>
      <nav aria-label="Pages">
        {PAGES.map((p) => (
          <Link
            key={p.href}
            href={p.href}
            prefetch={false}
            className="sr-only z-10 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-ink focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
          >
            {p.label}
          </Link>
        ))}
      </nav>
      <div ref={host} className="absolute inset-0" />
      <form ref={out} action="/auth/signout" method="post" className="sr-only">
        <button>Sign out</button>
      </form>
    </main>
  );
}
