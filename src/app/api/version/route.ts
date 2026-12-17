import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

let cached: string | null = null;

/** The build the server is running; the till reloads itself when this changes. */
export async function GET() {
  if (cached === null) {
    try {
      cached = fs.readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
    } catch {
      cached = "dev";
    }
  }
  return Response.json({ version: cached }, { headers: { "Cache-Control": "no-store" } });
}
