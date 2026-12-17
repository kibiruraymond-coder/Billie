import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { migrationsFolder, runMigrations } from "@/db/migrate";
import { adminEmails } from "@/lib/billing-store";

export const dynamic = "force-dynamic";

// Open /api/health to see whether Billie can reach its database. Shows no secrets.
export async function GET() {
  const report: Record<string, unknown> = {
    env: {
      DATABASE_URL: !!process.env.DATABASE_URL,
      SESSION_SECRET: (process.env.SESSION_SECRET ?? "").length >= 32,
      SECRETS_KEY: !!process.env.SECRETS_KEY,
      APP_URL: process.env.APP_URL ?? null,
      // How many admin emails the server can see (not the emails themselves).
      BILLIE_ADMIN_EMAILS: adminEmails().length,
    },
    migrationsFolder: fs.existsSync(path.join(migrationsFolder(), "meta", "_journal.json")),
  };
  const url = process.env.DATABASE_URL;
  if (url) {
    try {
      const u = new URL(url);
      report.databaseHost = u.hostname;
      report.databaseName = u.pathname.replace(/^\//, "");
      report.databaseUser = decodeURIComponent(u.username);
    } catch {
      report.databaseUrl = "not a valid URL (check for symbols like # or @ in the password)";
    }
    try {
      const conn = await mysql.createConnection({ uri: url, connectTimeout: 8000 });
      const [rows] = await conn.query("SHOW TABLES LIKE 'owners'");
      report.database = "connected";
      report.tables = (rows as unknown[]).length ? "ready" : "missing";
      await conn.end();
      if (report.tables === "missing") {
        try {
          await runMigrations();
          report.tables = "created just now";
        } catch (e) {
          report.migrationError = (e as Error).message;
        }
      }
    } catch (e) {
      const err = e as { code?: string; message?: string };
      report.database = "error";
      report.databaseError = err.code ?? err.message;
    }
  }
  const ok = report.database === "connected" && report.tables !== "missing" && !report.migrationError;
  return Response.json({ ok, ...report }, { status: ok ? 200 : 500 });
}
