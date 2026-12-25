import type { SubnavItem } from "@/components/layout/ModuleLayout";

export const ADMIN_SUBNAV: SubnavItem[] = [
  { label: "Overview", href: "/admin" },
  { label: "Users & RBAC", href: "/admin/users" },
  { label: "Orgs & Billing", href: "/admin/organizations" },
  { label: "Agents", href: "/admin/agents" },
  { label: "AI Models", href: "/admin/models" },
  { label: "Prompts", href: "/admin/prompts" },
  { label: "Workflows", href: "/admin/workflows" },
  { label: "Analytics", href: "/admin/analytics" },
  { label: "Audit Logs", href: "/admin/logs" },
  { label: "Security", href: "/admin/security" },
  { label: "System Health", href: "/admin/system" },
  { label: "Storage & Backups", href: "/admin/storage" },
  { label: "Search Index", href: "/admin/search" },
  { label: "Features & Settings", href: "/admin/settings" },
];
