"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { APP_NAV } from "@/constants/navigation";
import { NavIcon } from "@/components/navigation/NavIcon";

const bottomItems = [
  { id: "profile", label: "My Profile", href: "/profile" },
  { id: "settings", label: "Platform Settings", href: "/settings" },
];

interface AppSidebarProps {
  className?: string;
  activeNav?: string;
}

export function AppSidebar({ className, activeNav }: AppSidebarProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("nexus_sidebar_collapsed") === "1") {
        setCollapsed(true);
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("nexus_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        "hidden xl:flex flex-col shrink-0 border-r border-slate-200 bg-white/95 backdrop-blur-md transition-[width] duration-200 dark:border-white/[0.07] dark:bg-dark-950/90",
        collapsed ? "w-16" : "w-60",
        className,
      )}
    >
      <div className="flex items-center justify-between px-3 pt-3 pb-1">
        {!collapsed && (
          <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-dark-400">
            Workspace
          </span>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800 transition-colors dark:text-dark-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
            collapsed && "mx-auto",
          )}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 px-2.5 py-2 overflow-y-auto">
        {APP_NAV.map((item) => {
          const active =
            activeNav === item.id ||
            pathname === item.href ||
            pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.id}
              href={item.href}
              prefetch={true}
              title={collapsed ? item.label : undefined}
              className={cn(
                "group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors duration-150",
                collapsed && "justify-center px-0",
                active
                  ? "bg-brand-50 text-brand-700 font-semibold dark:bg-brand-600/15 dark:text-brand-300"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-dark-300 dark:hover:bg-white/[0.05] dark:hover:text-white",
              )}
            >
              {active && !collapsed && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-brand-600 dark:bg-brand-400" />
              )}
              <NavIcon
                id={item.id}
                className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  active
                    ? "text-brand-600 dark:text-brand-400"
                    : "text-slate-400 group-hover:text-slate-700 dark:text-dark-400 dark:group-hover:text-slate-200",
                )}
              />
              {!collapsed && <span className="truncate flex-1">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="px-2.5 pb-4 pt-2 border-t border-slate-200 dark:border-white/[0.07] space-y-0.5">
        {bottomItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.id}
              href={item.href}
              prefetch={true}
              title={collapsed ? item.label : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors duration-150",
                collapsed && "justify-center px-0",
                active
                  ? "bg-brand-50 text-brand-700 font-semibold dark:bg-brand-600/15 dark:text-brand-300"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-dark-300 dark:hover:bg-white/[0.05] dark:hover:text-white",
              )}
            >
              <NavIcon
                id={item.id}
                className={cn(
                  "h-4 w-4 shrink-0",
                  active ? "text-brand-600 dark:text-brand-400" : "text-slate-400 dark:text-dark-400",
                )}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </div>
    </aside>
  );
}
