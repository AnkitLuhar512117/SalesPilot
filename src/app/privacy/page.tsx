import { SiteFooter, SiteHeader } from "@/components/site";
import { config } from "@/lib/config";
import { currentContext } from "@/lib/server/context";

export const metadata = { title: "Privacy" };
export const dynamic = "force-dynamic";

export default async function Privacy() {
  const ctx = await currentContext();
  const c = config();
  const items: Array<[string, string]> = [
    ["What is stored", "Your account details (name, email and a hashed password if you use one), the records and transcripts in your workspace, and messages sent through the contact form."],
    ["Google sign-in", "Google tells us your name, email address and account identifier. We don’t receive your Google password and ask for no other access."],
    ["Language analysis", "Unless you choose basic analysis, transcript text is sent to Groq to be analyzed, with emails, phone numbers and card-like numbers masked; the real values are put back in SalesPilot afterwards. Names and business details are included."],
    ["Retention", `Transcripts in accounts are removed after ${c.TRANSCRIPT_RETENTION_DAYS} days and guest workspaces after ${c.DEMO_TTL_HOURS} hours. Removal runs when someone starts a new guest workspace, not on a timer. Managers can delete a meeting sooner.`],
    ["The site owner", "The owner can see who has signed up, usage totals and contact messages. The owner console does not show other workspaces’ transcripts. Whoever operates the database can technically access what is stored in it."],
    ["Cookies", "The cookie that keeps you signed in, which the site needs, and one that records your cookie choice for a year. If you accept, a guest's browser also remembers that the welcome tour was seen. No advertising or analytics trackers."],
  ];
  return (
    <>
      <SiteHeader signedIn={Boolean(ctx)} />
      <main className="container-x section max-w-3xl">
        <h1 className="text-4xl font-medium">Privacy</h1>
        <p className="mt-3 text-ink-soft">A plain description of how the software behaves. It is not a legal policy, and no compliance certification is claimed.</p>
        <dl className="mt-10 space-y-5">{items.map(([t, d]) => <div key={t} className="card p-6"><dt className="font-bold">{t}</dt><dd className="mt-2 text-sm leading-relaxed text-ink-soft">{d}</dd></div>)}</dl>
      </main>
      <SiteFooter />
    </>
  );
}
