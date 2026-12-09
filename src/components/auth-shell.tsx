import type { ReactNode } from "react";
import { Logo } from "./logo";

/** The plain frame used by the short account pages (welcome, invitation, verify, reset). */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col px-5 py-6 sm:px-10">
      <div className="flex items-center justify-between"><Logo /></div>
      <main className="flex flex-1 items-center justify-center py-10"><div className="w-full max-w-md">{children}</div></main>
    </div>
  );
}
