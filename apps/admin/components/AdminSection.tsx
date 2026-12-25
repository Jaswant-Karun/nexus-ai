"use client";

import { useEffect } from "react";

const CANONICAL_WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);

type AdminSectionProps = {
  eyebrow: string;
  title: string;
  description: string;
  targetPath?: string;
  rows?: Array<{ label: string; value: string; status?: string }>;
};

export function AdminSection({
  eyebrow,
  title,
  description,
  targetPath = "/admin",
}: AdminSectionProps) {
  const destination = `${CANONICAL_WEB_URL}${targetPath}`;

  useEffect(() => {
    window.location.replace(destination);
  }, [destination]);

  return (
    <main className="min-h-screen bg-[#090b12] p-5 text-slate-100 sm:p-8 flex items-center justify-center">
      <div className="max-w-lg rounded-2xl border border-white/10 bg-[#111521] p-6 space-y-3 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">{eyebrow}</p>
        <h1 className="text-2xl font-black text-white">{title}</h1>
        <p className="text-sm text-slate-400">{description}</p>
        <p className="text-xs text-slate-500">
          Administration has been consolidated into the canonical NEXUS Web Console.
        </p>
        <a
          href={destination}
          className="inline-block rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
        >
          Open Canonical Admin Console →
        </a>
      </div>
    </main>
  );
}
