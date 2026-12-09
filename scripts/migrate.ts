import { useDirectConnection } from "./load-env";
import { getDb } from "../src/lib/db/client";
import { migrate } from "../src/lib/db/migrate";

useDirectConnection();
const db = await getDb();
const applied = await migrate(db);
console.log(`${db.kind === "postgres" ? "Server database" : "Embedded database"}: ${applied.length ? `applied ${applied.join(", ")}` : "up to date."}`);
await db.close();