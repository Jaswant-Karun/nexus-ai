import { AdminSection } from "@/components/AdminSection";

export default function LogsPage() {
  return <AdminSection eyebrow="Observability" title="System logs" description="Review structured service, workflow, and security events." rows={[{ label: "Events today", value: "184,209" }, { label: "Errors today", value: "31", status: "Within threshold" }, { label: "Retention", value: "30 days" }]} />;
}
