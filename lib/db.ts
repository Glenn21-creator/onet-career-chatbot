import postgres from "postgres";

// The connection to your Supabase Postgres database. Runs on the server only.
// DATABASE_URL lives in .env.local and never reaches the browser.
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Add it to .env.local.");
}

// In dev, Next reloads modules often. Cache one client on globalThis so we do
// not open a new pool of connections on every reload.
const globalForDb = globalThis as unknown as { sql?: ReturnType<typeof postgres> };

export const sql =
  globalForDb.sql ?? postgres(connectionString, { ssl: "require" });

if (process.env.NODE_ENV !== "production") {
  globalForDb.sql = sql;
}
