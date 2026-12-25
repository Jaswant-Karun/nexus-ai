"use client";

import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";

interface AppShellProps {
  children: React.ReactNode;
  activeNav?: string;
  hideSidebar?: boolean;
}

export function AppShell({ children, activeNav, hideSidebar = false }: AppShellProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-dark-950 dark:text-slate-100 flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 min-w-0 overflow-hidden">
        {!hideSidebar && <AppSidebar activeNav={activeNav} />}
        <main className="flex-1 min-w-0 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
