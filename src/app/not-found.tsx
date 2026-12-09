import Link from "next/link";
import { Beam } from "@/components/beam";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-5 py-24 text-center">
      <div className="mx-auto w-fit"><Beam size={140} wave /></div>
      <h1 className="mt-4 text-4xl font-medium">Off course</h1>
      <p className="mt-3 text-ink-soft">That page or record doesn’t exist in your workspace.</p>
      <Link href="/" className="btn-primary btn-lg mt-6">Fly home</Link>
    </main>
  );
}
