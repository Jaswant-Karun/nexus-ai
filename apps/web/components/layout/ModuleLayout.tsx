"use client";

import { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";
import { NavIcon } from "@/components/navigation/NavIcon";
import { cn } from "@/lib/utils";
import { APP_NAV } from "@/constants/navigation";

export interface SubnavItem {
  label: string;
  href: string;
  badge?: string | number;
}

export interface ModuleLayoutProps {
  title: string;
  subtitle?: string;
  badge?: string;
  actions?: ReactNode;
  subnav?: SubnavItem[];
  children: ReactNode;
  activeNav?: string;
}

export const MAIN_NAV_ITEMS = APP_NAV;

export function ModuleLayout({
  title,
  subtitle,
  badge,
  actions,
  subnav,
  children,
  activeNav,
}: ModuleLayoutProps) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-dark-950 dark:text-slate-100 flex flex-col selection:bg-brand-500/30 transition-colors duration-150">
      <AppNavbar brandName="NEXUS AI" />

      <div className="flex flex-1 min-w-0">
        <AppSidebar activeNav={activeNav} className="hidden xl:flex" />

        <div className="flex-1 min-w-0 flex flex-col overflow-y-auto">
          <nav
            aria-label="Platform modules"
            className="flex xl:hidden gap-1 overflow-x-auto border-b border-slate-200 bg-white/95 dark:border-white/[0.06] dark:bg-dark-950/95 px-3 sm:px-5 py-2"
          >
            {APP_NAV.map((item) => {
              const isActive =
                activeNav === item.id ||
                pathname === item.href ||
                pathname.startsWith(item.href + "/");

              return (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 min-h-[36px] text-xs font-semibold transition-colors",
                    isActive
                      ? "bg-brand-600 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-dark-300 dark:hover:bg-white/[0.06] dark:hover:text-white",
                  )}
                >
                  <NavIcon id={item.id} className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <header className="border-b border-slate-200 bg-white/85 dark:border-white/[0.06] dark:bg-dark-900/40 backdrop-blur-md px-4 sm:px-6 py-4 sm:py-5 shrink-0 transition-colors">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 min-w-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words">
                    {title}
                  </h1>
                  {badge && (
                    <span className="rounded-full bg-brand-500/10 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300 border border-brand-500/25 text-[10px] font-bold px-2.5 py-0.5 uppercase tracking-wide shrink-0">
                      {badge}
                    </span>
                  )}
                </div>
                {subtitle && (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-dark-300 mt-1 max-w-3xl leading-relaxed">
                    {subtitle}
                  </p>
                )}
              </div>
              {actions && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
              )}
            </div>

            {subnav && subnav.length > 0 && (
              <div className="max-w-7xl mx-auto mt-3.5 pt-2.5 border-t border-slate-100 dark:border-white/[0.05] flex items-center gap-1 overflow-x-auto pb-1">
                {subnav.map((tab) => {
                  const isCurrent = pathname === tab.href;
                  return (
                    <Link
                      key={tab.href}
                      href={tab.href}
                      aria-current={isCurrent ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap",
                        isCurrent
                          ? "bg-brand-600 text-white shadow-sm"
                          : "text-slate-600 hover:text-slate-950 hover:bg-slate-100 dark:text-dark-300 dark:hover:text-white dark:hover:bg-white/[0.06]",
                      )}
                    >
                      <span>{tab.label}</span>
                      {tab.badge !== undefined && (
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none",
                            isCurrent
                              ? "bg-white/20 text-white"
                              : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-dark-300",
                          )}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </header>

          <main id="main-content" className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

export default ModuleLayout;
