import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { assertDemoEnvironment } from "../demo/config";

let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;

function getDb() {
  if (!_db) {
    // A demo process must never open the production database.
    assertDemoEnvironment();
    const connectionString =
      process.env.DATABASE_URL ??
      "postgresql://enigmic:enigmic@localhost:5433/enigmic_monitor";
    const client = postgres(connectionString, { max: 10 });
    _db = drizzle(client, { schema });
  }
  return _db;
}

export const db = new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
  get(_target, prop) {
    return Reflect.get(getDb(), prop);
  },
});
