"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import type { Profile } from "@/lib/types";
import {
  LayoutGrid,
  Orbit,
  Landmark,
  ArrowLeftRight,
  CalendarClock,
  CalendarCheck,
  ReceiptText,
  Boxes,
  FileUp,
  HandCoins,
  Menu,
  X,
  Search,
  Bell,
  LogOut,
} from "lucide-react";

const NAV = [
  { href: "/", label: "3D dashboard", icon: Orbit },
  { href: "/simple", label: "Simple view", icon: LayoutGrid },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/statements", label: "Import statements", icon: FileUp },
  { href: "/commitments", label: "Commitments", icon: CalendarClock },
  { href: "/monthly", label: "Monthly checklist", icon: CalendarCheck },
  { href: "/loans", label: "Loans", icon: HandCoins },
  { href: "/claims", label: "Claims", icon: ReceiptText },
  { href: "/services", label: "Services & AI", icon: Boxes },
];

function initials(name?: string | null, email?: string | null) {
  const base = name || email || "?";
  return base
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-1">
      {NAV.map((item) => {
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-canvas text-ink"
                : "text-ink-muted hover:bg-canvas/70 hover:text-ink"
            )}
          >
            <Icon
              className={cn("h-[18px] w-[18px]", active && "text-brand-600")}
            />
            {item.label}
            {active && (
              <span className="ml-auto h-1.5 w-1.5 rounded-full bg-brand-400" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.png"
        alt="Sarly Adre"
        className="h-9 w-9 shrink-0 rounded-xl object-contain"
      />
      <div className="leading-tight">
        <p className="text-sm font-bold tracking-tight">Sarly Adre</p>
        <p className="text-[11px] text-ink-muted">Finance</p>
      </div>
    </div>
  );
}

/** User avatar: photo when set, else coloured initials. */
function Avatar({
  url,
  name,
  email,
  className,
}: {
  url?: string | null;
  name?: string | null;
  email?: string | null;
  className: string;
}) {
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name || "avatar"}
        className={cn("shrink-0 rounded-full object-cover", className)}
      />
    );
  }
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-brand-400 font-bold text-ink",
        className
      )}
    >
      {initials(name, email)}
    </span>
  );
}

export function AppShell({
  profile,
  children,
}: {
  profile: Profile | null;
  children: React.ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  const name = profile?.full_name || profile?.email || "Member";

  return (
    <div className="app-tall mx-auto flex w-full max-w-[1400px]">
      {/* Desktop sidebar */}
      <aside className="app-side sticky hidden w-60 shrink-0 flex-col border-r border-line bg-card px-4 py-6 lg:flex">
        <Brand />
        <div className="mt-8 flex-1">
          <NavLinks />
        </div>
        <UserFooter
          name={name}
          email={profile?.email}
          avatarUrl={profile?.avatar_url}
        />
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-ink/30 backdrop-blur-sm"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute left-0 top-0 flex h-full w-[calc(16rem+env(safe-area-inset-left))] flex-col overflow-y-auto bg-card pb-[calc(1.5rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))] pr-4 pt-[calc(1.5rem+env(safe-area-inset-top))] shadow-pop">
            <div className="flex items-center justify-between">
              <Brand />
              <button
                onClick={() => setDrawer(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-line"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-8 flex-1">
              <NavLinks onNavigate={() => setDrawer(false)} />
            </div>
            <UserFooter
          name={name}
          email={profile?.email}
          avatarUrl={profile?.avatar_url}
        />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-[env(safe-area-inset-top)] z-30 flex items-center gap-3 border-b border-line bg-canvas/80 px-4 py-3 backdrop-blur-md sm:px-6">
          <button
            onClick={() => setDrawer(true)}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-card text-ink-muted shadow-card lg:hidden"
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>

          <div className="relative hidden max-w-md flex-1 sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <input
              placeholder="Quick search"
              className="w-full rounded-full border border-line bg-card py-2.5 pl-9 pr-4 text-sm outline-none placeholder:text-ink-soft focus:border-brand-300"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/"
              prefetch={false}
              title="Switch to the 3D dashboard"
              className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-3.5 text-sm font-medium text-white shadow-card transition hover:opacity-90"
            >
              <Orbit className="h-4 w-4" />
              3D view
            </Link>
            <button className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-ink-muted shadow-card hover:text-ink">
              <Bell className="h-[18px] w-[18px]" />
            </button>
            <div className="flex items-center gap-2.5 rounded-full bg-card py-1 pl-1 pr-3 shadow-card">
              <Avatar
                url={profile?.avatar_url}
                name={profile?.full_name}
                email={profile?.email}
                className="h-7 w-7 text-xs"
              />
              <span className="hidden text-sm font-medium sm:block">
                {name}
              </span>
            </div>
          </div>
        </header>

        <main key={pathname} className="page-in flex-1 px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pt-6">
          {children}
        </main>
      </div>
    </div>
  );
}

function UserFooter({
  name,
  email,
  avatarUrl,
}: {
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
}) {
  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex items-center gap-2.5 px-2">
        <Avatar url={avatarUrl} name={name} email={email} className="h-8 w-8 text-xs" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-[11px] text-ink-muted">{email}</p>
        </div>
        <form action="/auth/signout" method="post">
          <button
            type="submit"
            title="Sign out"
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-rose"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
