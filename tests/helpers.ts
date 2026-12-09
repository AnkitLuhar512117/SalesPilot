import { setProviderForTests } from "../src/lib/ai/gateway";
import { resolveSession, startDemo } from "../src/lib/auth/service";
import type { AuthContext } from "../src/lib/auth/context";
import { resetConfigForTests } from "../src/lib/config";
import { createPgliteDatabase, setDbForTests, withTenant, type Database } from "../src/lib/db/client";
import { listDeals } from "../src/lib/crm/repository";
import { SAMPLES } from "../src/lib/demo/samples";
import { SAMPLE_DEAL_NAMES } from "../src/lib/demo/seed";
import type { Engine } from "../src/lib/domain/types";
import { processTranscript } from "../src/lib/services/workflow";

export async function openTestDb(): Promise<Database> {
  const db = await createPgliteDatabase();
  setDbForTests(db);
  return db;
}

export async function closeTestDb(db: Database) {
  setDbForTests(undefined);
  setProviderForTests(undefined);
  await db.close();
}

export function setEnv(values: Record<string, string>) {
  Object.assign(process.env, values);
  resetConfigForTests();
}

let visitor = 0;
export async function newVisitor(): Promise<AuthContext> {
  const ip = `test-ip-${++visitor}`;
  const { token } = await startDemo(ip);
  const ctx = await resolveSession(token, ip);
  if (!ctx) throw new Error("session was not created");
  return ctx;
}

export async function dealByName(ctx: AuthContext, name: string) {
  const deal = (await withTenant(ctx.orgId, (q) => listDeals(q))).find((d) => d.name === name);
  if (!deal) throw new Error(`missing deal ${name}`);
  return deal;
}

export const sample = (id: string) => SAMPLES.find((s) => s.id === id)!;

export async function processSample(ctx: AuthContext, id: string, mode: Engine = "demo") {
  const s = sample(id);
  const deal = await dealByName(ctx, SAMPLE_DEAL_NAMES[s.dealKey]);
  const result = await processTranscript(ctx, { dealId: deal.id, format: "txt", text: s.transcript, title: s.title, mode });
  return { ...result, deal };
}
