"use client";

import { useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Database, Download } from "lucide-react";

export default function AdminBackupsPage() {
  const [status, setStatus] = useState<{ files: number; sizeGb: number; dbStatus: string } | null>(null);

  useEffect(() => {
    fetch("/api/admin/system", { cache: "no-store" })
      .then((r) => r.json())
      .then((json: { success?: boolean; data?: { storage: { files: number; sizeGb: number }; services: Array<{ id: string; status: string }> } }) => {
        if (json.success && json.data) {
          const pg = json.data.services.find((s) => s.id === "postgres");
          setStatus({
            files: json.data.storage.files,
            sizeGb: json.data.storage.sizeGb,
            dbStatus: pg?.status ?? "unavailable",
          });
        }
      })
      .catch(() => undefined);
  }, []);

  return (
    <ModuleLayout
      title="Data Export & Recovery Readiness"
      subtitle="Export live platform telemetry CSV & inspect PostgreSQL snapshot readiness"
      subnav={ADMIN_SUBNAV}
      actions={
        <a
          href="/api/analytics?range=all&format=csv"
          className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" /> Export Full Telemetry CSV
        </a>
      }
    >
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-2 text-xs">
        <div className="flex items-center gap-2 text-white font-bold text-sm">
          <Database className="w-4 h-4 text-emerald-400" />
          PostgreSQL Primary Status: {status ? status.dbStatus.toUpperCase() : "Checking…"}
        </div>
        <p className="text-slate-400">
          Active Workspace Volume: {status ? `${status.files} files (${status.sizeGb} GB)` : "Loading…"}
        </p>
        <p className="text-slate-500">
          Automated volume snapshots should be scheduled via PostgreSQL `pg_dump` or your infrastructure volume controller.
        </p>
      </div>
    </ModuleLayout>
  );
}
