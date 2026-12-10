"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  installGlobalAuthFetch,
  refreshBrowserSession,
} from "@/lib/auth-fetch";
import { isProtectedRoutePath } from "@/lib/protected-routes";

const PROACTIVE_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export function AuthSessionProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    return installGlobalAuthFetch();
  }, []);

  useEffect(() => {
    if (!pathname || !isProtectedRoutePath(pathname)) return;

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshBrowserSession();
      }
    };

    const timer = window.setInterval(() => {
      refreshIfVisible();
    }, PROACTIVE_REFRESH_INTERVAL_MS);

    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [pathname]);

  return <>{children}</>;
}
