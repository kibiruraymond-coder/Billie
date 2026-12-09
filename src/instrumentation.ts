// Runs once when the server starts, whatever start command the host uses:
// brings the database tables up to date before any page is served.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runMigrations } = await import("./db/migrate");
  try {
    await runMigrations();
    console.log("[billie] database is up to date");
  } catch (e) {
    console.error("[billie] could not update the database:", (e as Error).message);
  }
}
