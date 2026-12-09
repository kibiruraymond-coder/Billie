import "server-only";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { billiePool?: mysql.Pool };

function getPool() {
  if (!globalForDb.billiePool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const pool = mysql.createPool({ uri: url, connectionLimit: 10, timezone: "Z" });
    // Keep every database session in UTC so times read back exactly as written.
    pool.on("connection", (conn) => {
      conn.query("SET time_zone = '+00:00'");
    });
    globalForDb.billiePool = pool;
  }
  return globalForDb.billiePool;
}

export const db = drizzle(getPool(), { schema, mode: "default" });
export type DB = typeof db;
export { schema };
