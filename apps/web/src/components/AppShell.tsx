"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isPublicRoute } from "@/lib/routes";
import { Sidebar } from "./Sidebar";
import { UserHeader } from "./UserHeader";

// Signed-in pages get the sidebar and header. Public pages (/checkin, /apply, /sign-in,
// /set-password) stand alone with no nav (decided Nov 30).
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (!pathname || isPublicRoute(pathname)) return <>{children}</>;
  return (
    <div className="md:flex">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <UserHeader />
        {children}
      </div>
    </div>
  );
}
