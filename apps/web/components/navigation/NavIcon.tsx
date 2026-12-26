"use client";

import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  FolderKanban,
  GitBranch,
  HardDrive,
  HelpCircle,
  LayoutDashboard,
  MessageSquare,
  Plug,
  Search,
  Settings,
  Share2,
  Shield,
  User,
} from "lucide-react";

export function NavIcon({ id, className = "h-4 w-4" }: { id: string; className?: string }) {
  switch (id) {
    case "dashboard":
      return <LayoutDashboard className={className} aria-hidden="true" />;
    case "intelligence-center":
      return <Cpu className={className} aria-hidden="true" />;
    case "agents":
      return <Bot className={className} aria-hidden="true" />;
    case "chat":
      return <MessageSquare className={className} aria-hidden="true" />;
    case "problem-understanding":
      return <Compass className={className} aria-hidden="true" />;
    case "workflows":
      return <GitBranch className={className} aria-hidden="true" />;
    case "projects":
      return <FolderKanban className={className} aria-hidden="true" />;
    case "workspace":
      return <BookOpen className={className} aria-hidden="true" />;
    case "storage":
      return <HardDrive className={className} aria-hidden="true" />;
    case "search":
      return <Search className={className} aria-hidden="true" />;
    case "knowledge-graph":
      return <Share2 className={className} aria-hidden="true" />;
    case "memory":
      return <Database className={className} aria-hidden="true" />;
    case "analytics":
      return <BarChart3 className={className} aria-hidden="true" />;
    case "reports":
      return <FileText className={className} aria-hidden="true" />;
    case "calendar":
      return <Calendar className={className} aria-hidden="true" />;
    case "integrations":
      return <Plug className={className} aria-hidden="true" />;
    case "organization":
      return <Building2 className={className} aria-hidden="true" />;
    case "developer":
      return <Code2 className={className} aria-hidden="true" />;
    case "admin":
      return <Shield className={className} aria-hidden="true" />;
    case "help":
      return <HelpCircle className={className} aria-hidden="true" />;
    case "profile":
      return <User className={className} aria-hidden="true" />;
    case "settings":
      return <Settings className={className} aria-hidden="true" />;
    default:
      return <LayoutDashboard className={className} aria-hidden="true" />;
  }
}
