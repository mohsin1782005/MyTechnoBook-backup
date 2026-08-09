"use client";

import Sidebar from "@/components/Sidebar";
import CommandPalette from "@/components/CommandPalette";
import type { StoredSession } from "@/lib/auth";

/**
 * Shared shell for every authenticated screen except POS (which keeps its own
 * full-width, no-sidebar layout - a different, cashier-facing workflow). Each page
 * keeps its own inner max-width wrapper and header/title; this only supplies the
 * persistent sidebar and a scrollable content area next to it.
 */
export default function DashboardLayout({
  session,
  children,
}: {
  session: StoredSession;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-screen w-full overflow-hidden">
      <Sidebar session={session} />
      <main className="flex-1 overflow-y-auto bg-light-grey">{children}</main>
      <CommandPalette role={session.user.role} />
    </div>
  );
}
