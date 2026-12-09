/**
 * Site operator only: reset someone's approval phone code when they lost their phone and their backup codes and
 * no other workspace admin can reset it. They must set up a phone again before they can approve.
 *
 *   npm run mfa:reset -- person@company.com
 *
 * Uses the same database as the app: embedded PGlite (stop `npm run dev` first, it holds the database), or the
 * server database in DATABASE_URL. The reset is written to the audit log of each workspace the person is in.
 */
import "./load-env";
import { operatorResetMfa } from "../src/lib/auth/mfa";
import { getDb } from "../src/lib/db/client";

const email = process.argv[2]?.trim();
if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
  console.error("Usage: npm run mfa:reset -- person@company.com");
  process.exit(1);
}
const db = await getDb();
const result = await operatorResetMfa(email);
console.log(result
  ? `Phone code reset for ${result.name} (${result.workspaces} workspace${result.workspaces === 1 ? "" : "s"}). They must set it up again in Settings before approving.`
  : "No account with that email address.");
await db.close();
