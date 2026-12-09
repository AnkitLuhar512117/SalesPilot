/**
 * Daily exchange rates from free, keyless public sources. Nothing here costs money or needs an account.
 *
 * One shared copy is kept in the database and refreshed at most every 12 hours, in the background, so pages never wait
 * on it once a first copy exists. If every source fails, the last copy is kept and marked stale; if there has never been
 * a copy, workspaces fall back to the rates their admin typed. Requests carry no data about the workspace or its users.
 */
import { config } from "../config";
import { asSystem, getDb, type Database } from "../db/client";
import { AppError } from "../errors";
import { logger } from "../observability/logger";

export interface LiveRates {
  /** How many units of each currency one US dollar buys. */
  perUsd: Record<string, number>;
  source: string;
  /** The source's own page, shown as attribution next to the rates. */
  sourceUrl: string;
  /** When the source published these rates. */
  publishedAt: string;
  fetchedAt: string;
}

interface Source { name: string; home: string; url: string; read: (body: unknown) => { perUsd: Record<string, number>; publishedAt: Date } | null }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** The European Central Bank's reference rates, served by Frankfurter: free, keyless, and no credit line required. */
const readEcb = (body: unknown) => {
  const b = obj(body);
  if (b.base !== "USD" || typeof b.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return null;
  // The ECB publishes at about 16:00 Central European Time.
  return { perUsd: { ...(obj(b.rates) as Record<string, number>), USD: 1 }, publishedAt: new Date(`${b.date}T15:00:00Z`) };
};

/** Tried in order: the same ECB rates from Frankfurter's two addresses. */
const SOURCES: Source[] = [
  { name: "Frankfurter (European Central Bank rates)", home: "https://frankfurter.dev", url: "https://api.frankfurter.dev/v1/latest?base=USD", read: readEcb },
  { name: "Frankfurter (European Central Bank rates)", home: "https://frankfurter.dev", url: "https://api.frankfurter.app/latest?base=USD", read: readEcb },
];
const SOURCE_NAMES = new Set(SOURCES.map((s) => s.name));

/**
 * Currencies the ECB doesn't publish that are fixed to the US dollar by their central banks, so the rate is known
 * without a market source. Used only when the source has no rate of its own for them.
 */
const PEGGED_PER_USD: Record<string, number> = { AED: 3.6725, SAR: 3.75, QAR: 3.64, OMR: 0.3845, BHD: 0.376, JOD: 0.709 };

const FRESH_MS = 12 * 3_600_000;
const RETRY_AFTER_FAILURE_MS = 30 * 60_000;
/** Rates older than this are marked stale wherever they are shown. Covers weekends, when the ECB doesn't publish. */
export const STALE_MS = 4 * 86_400_000;
const CODE = /^[A-Z]{3}$/;

let fetchOverride: typeof fetch | undefined;
let lastFailure = 0;
let inflight: Promise<LiveRates | null> | null = null;

/** Tests supply a fake source; without one, tests never reach the network. */
export function setFxFetchForTests(impl: typeof fetch | undefined) {
  fetchOverride = impl;
  lastFailure = 0;
  memo = null;
  inflight = null;
}

const canFetch = () => config().FX_LIVE_ENABLED && (Boolean(fetchOverride) || process.env.NODE_ENV !== "test");

function clean(perUsd: Record<string, number>): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const [code, rate] of Object.entries(perUsd)) if (CODE.test(code) && typeof rate === "number" && Number.isFinite(rate) && rate > 0) out[code] = rate;
  return out.USD === 1 && Object.keys(out).length >= 10 ? out : null;
}

// The shared copy is the same for everybody and changes about twice a day, so each server keeps it in memory for a few
// minutes instead of reading it from the database on every page.
const MEMO_MS = 5 * 60_000;
let memo: { db: Database; at: number; value: LiveRates | null } | null = null;

async function stored(): Promise<LiveRates | null> {
  const db = await getDb();
  if (memo && memo.db === db && Date.now() - memo.at < MEMO_MS) return memo.value;
  const value = await readStored();
  memo = { db, at: Date.now(), value };
  return value;
}

async function readStored(): Promise<LiveRates | null> {
  const [row] = await asSystem((q) => q.query<{ per_usd: Record<string, number>; source: string; source_url: string; published_at: string | Date; fetched_at: string | Date }>(
    "SELECT per_usd, source, source_url, published_at, fetched_at FROM fx_live WHERE id = 1"));
  return row ? { perUsd: row.per_usd, source: row.source, sourceUrl: row.source_url, publishedAt: new Date(row.published_at).toISOString(), fetchedAt: new Date(row.fetched_at).toISOString() } : null;
}

async function refresh(): Promise<LiveRates | null> {
  const get = fetchOverride ?? fetch;
  for (const source of SOURCES) {
    try {
      const res = await get(source.url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000), cache: "no-store" });
      if (!res.ok) throw Object.assign(new Error("status"), { code: `http_${res.status}` });
      const read = source.read(await res.json());
      const perUsd = read && clean({ ...PEGGED_PER_USD, ...read.perUsd });
      if (!read || !perUsd || Number.isNaN(read.publishedAt.getTime())) throw Object.assign(new Error("shape"), { code: "unexpected_response" });
      const live: LiveRates = { perUsd, source: source.name, sourceUrl: source.home, publishedAt: read.publishedAt.toISOString(), fetchedAt: new Date().toISOString() };
      await asSystem((q) => q.query(
        `INSERT INTO fx_live (id, per_usd, source, source_url, published_at, fetched_at) VALUES (1, $1::jsonb, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET per_usd = excluded.per_usd, source = excluded.source, source_url = excluded.source_url,
           published_at = excluded.published_at, fetched_at = excluded.fetched_at`,
        [JSON.stringify(perUsd), live.source, live.sourceUrl, live.publishedAt, live.fetchedAt]));
      memo = { db: await getDb(), at: Date.now(), value: live };
      logger.info("fx.refreshed", { source: source.name, currencies: Object.keys(perUsd).length });
      lastFailure = 0;
      return live;
    } catch (error) {
      logger.warn("fx.source_failed", { source: source.name, code: (error as { code?: string; name?: string }).code ?? (error as { name?: string }).name ?? "error" });
    }
  }
  lastFailure = Date.now();
  return null;
}

/**
 * The shared rates. Starts a background refresh when they are more than 12 hours old; waits for it only when there is
 * no copy at all yet. Never throws.
 */
export async function liveRates(): Promise<{ rates: LiveRates | null; stale: boolean }> {
  let have: LiveRates | null = null;
  try {
    have = await stored();
  } catch {
    return { rates: null, stale: true };
  }
  // A copy from a source no longer used is replaced straight away.
  const old = !have || !SOURCE_NAMES.has(have.source) || Date.now() - Date.parse(have.fetchedAt) > FRESH_MS;
  if (old && canFetch() && Date.now() - lastFailure > RETRY_AFTER_FAILURE_MS) {
    inflight ??= refresh().finally(() => { inflight = null; });
    if (!have) have = await inflight;
  }
  return { rates: have, stale: !have || Date.now() - Date.parse(have.publishedAt) > STALE_MS };
}

/** An admin's "Refresh now". Refuses when live rates are switched off on this site. */
export async function refreshLiveRates(): Promise<LiveRates | null> {
  if (!canFetch()) throw new AppError("conflict", "Live exchange rates are switched off on this site.");
  inflight ??= refresh().finally(() => { inflight = null; });
  return inflight;
}

/** What one unit of each currency is worth in `base`, from rates per US dollar. Empty when the source doesn't cover `base`. */
export function ratesIn(base: string, perUsd: Record<string, number>): Record<string, number> {
  const baseRate = perUsd[base];
  if (!baseRate) return {};
  const out: Record<string, number> = {};
  for (const [code, rate] of Object.entries(perUsd)) if (code !== base) out[code] = Number((baseRate / rate).toPrecision(8));
  return out;
}
