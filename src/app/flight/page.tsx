import Link from "next/link";
import { FlightClip } from "@/components/flight-clip";
import { STORY } from "@/components/flight-story";
import { SiteFooter, SiteHeader } from "@/components/site";
import { currentContext } from "@/lib/server/context";

export const metadata = {
  title: "Flight SP-101",
  description: "A short cartoon (under a minute): how a B2B consulting team stops losing time and deadlines to sales admin with SalesPilot.",
};
export const dynamic = "force-dynamic";

/** Opened from the code on the landing page's boarding pass. */
export default async function FlightPage() {
  const ctx = await currentContext();
  return (
    <>
      <SiteHeader signedIn={Boolean(ctx)} />
      <main className="container-x py-8 sm:py-12">
        <div className="mx-auto mb-6 max-w-2xl text-center">
          <p className="text-xs font-bold tracking-[0.2em] text-ink-faint uppercase">Your boarding pass, scanned</p>
          <h1 className="mt-1 text-3xl font-medium sm:text-4xl">Flight SP-101: from busywork to a closed deal</h1>
        </div>
        <FlightClip />
        <details className="mx-auto mt-8 max-w-2xl rounded-2xl border border-line bg-surface p-5 text-sm">
          <summary className="cursor-pointer font-semibold">Read the story as text</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-ink-soft">
            {STORY.map((s) => <li key={s.title}><span className="font-semibold text-ink">{s.title}.</span> {s.caption}</li>)}
          </ol>
          <p className="mt-3 text-xs text-ink-faint">Kestrel &amp; Vale, Larkspur Foods and everyone in the story are made up.</p>
        </details>
        <p className="mt-6 text-center text-sm"><Link href="/" className="link">Back to the home page</Link></p>
      </main>
      <SiteFooter />
    </>
  );
}
