import path from "node:path";
import fs from "node:fs";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";

export function migrationsFolder() {
  return path.join(process.cwd(), "drizzle");
}

export async function runMigrations() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const folder = migrationsFolder();
  if (!fs.existsSync(path.join(folder, "meta", "_journal.json"))) {
    throw new Error(`migrations folder not found at ${folder}`);
  }
  const conn = await mysql.createConnection({ uri: url });
  try {
    await migrate(drizzle(conn), { migrationsFolder: folder });
  } finally {
    await conn.end();
  }
}
