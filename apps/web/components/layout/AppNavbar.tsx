"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Bell, ChevronDown, CreditCard, LogOut, Menu, Settings, User, X } from "lucide-react";
import { ZapIcon } from "@/components/ui/Icons";
import { useAuth } from "@/hooks/useAuth";
import { useClickOutside } from "@/hooks/useClickOutside";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { APP_NAV } from "@/constants/navigation";
import { NavIcon } from "@/components/navigation/NavIcon";
import { cn } from "@/lib/utils";

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return (parts[0] ?? "U").slice(0, 2).toUpperCase();
  return ((parts[0]?.[0] ?? "") + (parts[parts.length - 1]?.[0] ?? "")).toUpperCase();
}

const NAV_GROUPS: Array<{ title: string; ids: string[] }> = [
  { title: "Core AI", ids: ["dashboard", "chat", "problem-understanding", "agents"] },
  { title: "Automation & Build", ids: ["workflows", "projects", "calendar", "integrations"] },
  { title: "Data & Intelligence", ids: ["workspace", "storage", "search", "knowledge-graph", "memory", "analytics", "reports"] },
  { title: "Governance & Account", ids: ["organization", "developer", "admin", "help", "settings"] },
];

interface AppNavbarProps {
  brandName?: string;
  showBackButton?: boolean;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
}

export function AppNavbar({
  brandName = "NEXUS AI",
  showBackButton = false,
  backHref = "/dashboard",
  backLabel = "Back to Dashboard",
  actions,
}: AppNavbarProps) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useClickOutside(menuRef as React.RefObject<HTMLElement>, () => setMenuOpen(false));

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/90 backdrop-blur-xl px-3 sm:px-5 transition-colors dark:border-white/[0.07] dark:bg-dark-950/90">
        {/* Left: Mobile Drawer Trigger, Brand & Optional Back */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            className="flex xl:hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors dark:border-white/10 dark:bg-white/[0.04] dark:text-dark-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link href="/dashboard" className="flex items-center gap-2 group shrink-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 shadow-sm shadow-brand-600/30 transition-shadow group-hover:shadow-brand-500/40">
              <ZapIcon size={13} className="text-white" />
            </div>
            <span className="text-sm font-extrabold tracking-tight">
              <span className="text-slate-900 dark:text-white">{brandName.split(" ")[0]}</span>
              {brandName.split(" ")[1] && (
                <span className="text-brand-600 dark:text-brand-400"> {brandName.split(" ")[1]}</span>
              )}
            </span>
          </Link>

          {showBackButton && (
            <Link
              href={backHref}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 px-2.5 sm:px-3 py-1 text-xs font-semibold text-brand-600 hover:text-brand-700 transition-colors dark:border-white/10 dark:bg-white/[0.04] dark:text-brand-300 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{backLabel}</span>
            </Link>
          )}
        </div>

        {/* Right: Actions, Theme, Notifications, User */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {actions}
          <ThemeToggle />

          <Link
            href="/notifications"
            aria-label="View notifications"
            className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors dark:border-white/10 dark:bg-white/[0.04] dark:text-dark-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Bell className="h-4 w-4" />
            <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-brand-500 ring-2 ring-white dark:ring-dark-950" />
          </Link>

          {!loading && !user ? (
            <Link
              href="/login"
              className="flex items-center gap-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors"
            >
              Sign in
            </Link>
          ) : (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex items-center gap-2 rounded-xl border border-transparent p-1 sm:px-2.5 sm:py-1 hover:border-slate-200 hover:bg-slate-100 dark:hover:border-white/10 dark:hover:bg-white/[0.05] transition-colors"
                aria-expanded={menuOpen}
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white shadow-sm shrink-0">
                  {loading ? "…" : user ? getInitials(user.name) : "U"}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-semibold text-slate-800 dark:text-white leading-none">
                    {loading ? "Loading…" : user?.name ?? "User"}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500 dark:text-dark-400 leading-none">
                    {user?.organization?.name ?? "Workspace"}
                  </p>
                </div>
                <ChevronDown
                  className={cn("hidden sm:block h-3 w-3 text-slate-400 dark:text-dark-400 transition-transform", menuOpen && "rotate-180")}
                />
              </button>

              {menuOpen && user && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-xl dark:border-white/[0.08] dark:bg-dark-900 dark:text-white dark:shadow-2xl dark:shadow-black/50 overflow-hidden z-50">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-white/[0.06]">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white shrink-0">
                        {getInitials(user.name)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{user.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-dark-400 truncate">{user.email}</p>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 dark:text-dark-400 truncate">
                        {user.organization?.name ?? "Workspace"}
                      </span>
                      <span className="rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-300 px-2 py-0.5 text-[10px] font-semibold uppercase">
                        {user.organization?.plan ?? "FREE"}
                      </span>
                    </div>
                  </div>

                  <div className="py-1.5">
                    {[
                      { href: "/profile", icon: <User className="h-3.5 w-3.5" />, label: "My Profile" },
                      { href: "/settings", icon: <Settings className="h-3.5 w-3.5" />, label: "Settings" },
                      { href: "/billing", icon: <CreditCard className="h-3.5 w-3.5" />, label: "Billing" },
                    ].map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-dark-200 dark:hover:bg-white/[0.05] dark:hover:text-white transition-colors"
                      >
                        <span className="text-slate-400 dark:text-dark-400">{item.icon}</span>
                        {item.label}
                      </Link>
                    ))}
                  </div>

                  <div className="border-t border-slate-100 dark:border-white/[0.06] py-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/[0.08] transition-colors"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Mobile & Tablet Slide-Over Navigation Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Platform navigation drawer"
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white dark:border-white/[0.08] dark:bg-dark-950 shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-white/[0.07]">
              <Link href="/dashboard" onClick={() => setDrawerOpen(false)} className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600">
                  <ZapIcon size={13} className="text-white" />
                </div>
                <span className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
                  NEXUS <span className="text-brand-600 dark:text-brand-400">AI</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-dark-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-dark-400">
                    {group.title}
                  </p>
                  {group.ids.map((id) => {
                    const item = APP_NAV.find((n) => n.id === id);
                    if (!item) return null;
                    const active = pathname === item.href || pathname.startsWith(item.href + "/");
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        onClick={() => setDrawerOpen(false)}
                        className={cn(
                          "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-brand-50 text-brand-700 font-semibold dark:bg-brand-600/15 dark:text-brand-300"
                            : "text-slate-700 hover:bg-slate-100 dark:text-dark-200 dark:hover:bg-white/[0.05] dark:hover:text-white",
                        )}
                      >
                        <NavIcon
                          id={item.id}
                          className={cn("h-4 w-4 shrink-0", active ? "text-brand-600 dark:text-brand-400" : "text-slate-400 dark:text-dark-400")}
                        />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}
    </>
  );
}

export default AppNavbar;
