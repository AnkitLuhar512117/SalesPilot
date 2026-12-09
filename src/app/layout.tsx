import type { Metadata } from "next";
import { Buddy } from "@/components/buddy";
import { CookieConsent } from "@/components/cookie-consent";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SalesPilot — CRM updates you can trust", template: "%s · SalesPilot" },
  description: "SalesPilot turns sales conversations into evidence-backed CRM updates that a person approves.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Smooth scrolling (globals.css) is for links within a page; data-scroll-behavior lets Next.js jump straight to the
    // top when moving to another page instead of gliding there.
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        {children}
        <Buddy />
        <CookieConsent />
      </body>
    </html>
  );
}
