/**
 * Draws the email banner (the "sunrise card": Beam in front of a yellow sun, the SalesPilot logo and name, the
 * one-liner and the site address) as public/email/banner.png, to attach to every email the app sends.
 *
 *   npm run email:banner                      needs APP_URL in .env.local to be the site's public https address
 *   npm run email:banner -- --preview out.png  draws it with a stand-in address, to look at the design
 *
 * The address is baked into the picture, so run it again whenever APP_URL changes. Uses an installed Microsoft
 * Edge (set E2E_BROWSER_CHANNEL for another browser), as the browser tests do.
 */
import "./load-env";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const previewAt = args[0] === "--preview" ? args[1] : undefined;
if (args[0] === "--preview" && !previewAt) throw new Error("Give a file to write the preview to: --preview out.png");

const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
if (!previewAt && !appUrl.startsWith("https://")) {
  console.error("APP_URL must be the site's public https address before the banner is drawn (it is printed on it).");
  process.exit(1);
}
const address = previewAt ? "salespilot.example" : appUrl.replace(/^https:\/\//, "");
const output = previewAt ? resolve(previewAt) : resolve("public/email/banner.png");

const file = (p: string) => pathToFileURL(resolve(p)).href;
const fonts = "node_modules/@fontsource-variable";
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const paw = `<svg width="22" height="22" viewBox="0 0 24 24" fill="#e0b92a" style="transform:rotate(20deg);opacity:.6"><ellipse cx="12" cy="16" rx="5.2" ry="4.4"/><circle cx="5.5" cy="10" r="2.3"/><circle cx="9.5" cy="5.8" r="2.3"/><circle cx="14.5" cy="5.8" r="2.3"/><circle cx="18.5" cy="10" r="2.3"/></svg>`;

const html = `<!DOCTYPE html><html><head><style>
@font-face{font-family:'Fraunces';src:url(${file(`${fonts}/fraunces/files/fraunces-latin-full-normal.woff2`)}) format('woff2');font-weight:100 900;font-style:normal}
@font-face{font-family:'Fraunces';src:url(${file(`${fonts}/fraunces/files/fraunces-latin-full-italic.woff2`)}) format('woff2');font-weight:100 900;font-style:italic}
@font-face{font-family:'Manrope';src:url(${file(`${fonts}/manrope/files/manrope-latin-wght-normal.woff2`)}) format('woff2');font-weight:200 800}
*{box-sizing:border-box}
body{margin:0;background:transparent}
#banner{display:inline-block;padding:0 8px 8px 0}
.card{position:relative;width:690px;padding:22px 26px 20px 222px;background:linear-gradient(135deg,#fffcf5 0%,#fff8e3 55%,#fdefc2 100%);border:2px solid #1c1b18;border-radius:22px;box-shadow:6px 6px 0 #1c1b18;overflow:hidden}
.card:before{content:"";position:absolute;inset:7px;border:1px solid #e3d6b3;border-radius:16px}
.sun,.rays{position:absolute;left:-40px;bottom:-78px;width:230px;height:230px;border-radius:50%}
.sun{background:radial-gradient(circle,#ffe27a 0%,#ffd43b 62%,#f6c419 100%);border:2px solid #1c1b18}
.rays{background:repeating-conic-gradient(from 0deg,rgba(28,27,24,.06) 0deg 6deg,transparent 6deg 15deg)}
.beam{position:absolute;left:36px;bottom:12px}
.seal{position:absolute;right:22px;top:18px;width:64px;height:64px;border-radius:50%;border:1.5px dashed #c2410c;display:flex;align-items:center;justify-content:center;transform:rotate(-12deg);color:#c2410c;font:800 7.5px Manrope;letter-spacing:1.2px;text-align:center;line-height:1.35}
.badge{display:inline-block;background:#ffd43b;color:#1c1b18;border:1.5px solid #1c1b18;border-radius:999px;font-family:'Fraunces',Georgia,serif;font-style:italic;font-weight:500;font-size:15px;padding:3px 14px 4px;font-variation-settings:'SOFT' 100,'WONK' 1}
.brand{display:flex;align-items:center;gap:10px;margin-top:12px}
.brand img{display:block;border-radius:9px}
.word{font-family:'Fraunces',Georgia,serif;font-size:27px;font-weight:650;letter-spacing:-0.6px;color:#1c1b18;font-variation-settings:'SOFT' 30,'opsz' 96}
.word b{font-weight:650;background:#ffd43b;border-radius:6px;padding:0 6px;margin-left:2px}
.line{font-family:'Fraunces',Georgia,serif;font-size:18.5px;white-space:nowrap;line-height:1.3;color:#1c1b18;margin:12px 0 0;font-variation-settings:'SOFT' 80}
.line i{font-weight:500}
.mark{background:linear-gradient(transparent 58%,#ffd43b 58%,#ffd43b 92%,transparent 92%);padding:0 2px;border-radius:2px}
.foot{display:flex;align-items:center;gap:12px;margin-top:14px}
.link{font:700 12px Manrope;color:#c2410c;letter-spacing:0.2px}
.rule{flex:1;height:1px;background:linear-gradient(90deg,#d9c99f,transparent)}
</style></head><body><div id="banner"><div class="card">
<div class="sun"></div><div class="rays"></div>
<img class="beam" src="${file("public/email/beam.png")}" width="112" height="112" alt="">
<div class="seal">BEFORE<br>&amp; AFTER<br>EVERY CALL</div>
<span class="badge">Woof! Beam says hi</span>
<div class="brand"><img src="${file("public/email/logo.png")}" width="34" height="34" alt=""><span class="word">Sales<b>Pilot</b></span></div>
<p class="line"><i>Turn every</i> <span class="mark">client call</span> <i>into a CRM you can</i> <span class="mark">trust</span>.</p>
<div class="foot"><span class="link">${escape(address)} &rarr;</span><span class="rule"></span>${paw}</div>
</div></div></body></html>`;

const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || "msedge" });
try {
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 760, height: 320 } });
  // A page opened from a file may load the fonts and pictures from the project; one set with setContent may not.
  const pageFile = join(mkdtempSync(join(tmpdir(), "sp-banner-")), "banner.html");
  writeFileSync(pageFile, html);
  await page.goto(pathToFileURL(pageFile).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.locator("#banner").screenshot({ path: output, omitBackground: true });
  console.log(`Banner written to ${output} (${address}).`);
} finally {
  await browser.close();
}
