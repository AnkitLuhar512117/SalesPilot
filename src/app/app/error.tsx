"use client";

import { Beam } from "@/components/beam";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card pop p-10 text-center">
      <div className="mx-auto w-fit"><Beam size={100} /></div>
      <h1 className="mt-3 text-2xl font-medium">This page could not be loaded</h1>
      <p className="mt-2 text-sm text-ink-soft">The record may have been deleted, or something went wrong on our side.</p>
      <button className="btn-primary mt-5" onClick={reset}>Try again</button>
    </div>
  );
}
