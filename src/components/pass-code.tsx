"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

/**
 * The boarding pass's code: a real QR code a phone camera can scan, for this site's own address, so it works on any
 * deployment without configuration. It opens the Flight SP-101 clip; on a computer it is a link to the same page.
 */
export function PassCode() {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(`${window.location.origin}/flight`, { type: "svg", margin: 2, errorCorrectionLevel: "M", color: { dark: "#1c1b18", light: "#fffcf5" } })
      .then((out) => { if (live) setSvg(out); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return (
    <Link href="/flight" className="group mt-5 flex w-fit flex-col items-start gap-2 rounded-xl outline-offset-4" aria-label="Watch Flight SP-101, a story under a minute (or scan the code with your phone)">
      <span className="grid size-32 place-items-center rounded-lg border-2 border-[#1c1b18] bg-[#fffcf5] p-1 transition-transform group-hover:-translate-y-0.5 group-hover:shadow-[3px_3px_0_#1c1b18]">
        {svg ? <span aria-hidden className="block size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} /> : <span aria-hidden className="block size-full animate-pulse rounded bg-[#1c1b18]/10" />}
      </span>
      <span className="text-[0.68rem] font-bold tracking-[0.2em] text-[#1c1b18]/70 uppercase group-hover:underline">Scan or tap · Flight SP-101</span>
    </Link>
  );
}
