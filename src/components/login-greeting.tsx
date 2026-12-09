"use client";

import { useEffect, useState } from "react";
import { Beam } from "./beam";

/** Beam says hi on the sign-in page, beside the form so it never covers a button. */
export function LoginGreeting({ size, className = "" }: { size: number; className?: string }) {
  const [hello, setHello] = useState("Hi there");
  useEffect(() => {
    const hour = new Date().getHours();
    setHello(hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");
  }, []);
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="shrink-0"><Beam size={size} wave interactive /></div>
      <p className="pop rounded-3xl rounded-bl-md border-2 border-ink bg-raised px-4 py-3 text-sm text-ink" style={{ animationDelay: "500ms" }}>
        <span className="block font-display text-lg font-semibold">{hello}! I’m Beam <span aria-hidden>👋</span></span>
        <span className="text-ink-soft">Great to see you.</span>
      </p>
    </div>
  );
}
