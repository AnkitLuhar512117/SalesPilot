import Link from "next/link";
import { Faq } from "@/components/landing";
import { SiteFooter, SiteHeader } from "@/components/site";
import { currentContext } from "@/lib/server/context";

export const metadata = { title: "FAQ" };
export const dynamic = "force-dynamic";

export default async function FaqPage() {
  const ctx = await currentContext();
  return (
    <>
      <SiteHeader signedIn={Boolean(ctx)} />
      <main className="container-x section max-w-3xl">
        <h1 className="text-4xl font-medium">Good questions.</h1>
        <p className="mt-3 text-ink-soft">Can’t find yours? <Link href="/#contact" className="link">Write to us</Link>, or tap Beam in the corner.</p>
        <div className="mt-10"><Faq /></div>
      </main>
      <SiteFooter />
    </>
  );
}
