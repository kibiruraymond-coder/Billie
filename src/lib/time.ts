// Billie shops are in Kenya (Africa/Nairobi, UTC+3, no daylight saving).
const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight at the start of the shop's current day, as a UTC Date. */
export function startOfShopDay(now = new Date(), daysAgo = 0): Date {
  const local = now.getTime() + OFFSET_MS;
  const midnightLocal = Math.floor(local / DAY_MS) * DAY_MS;
  return new Date(midnightLocal - OFFSET_MS - daysAgo * DAY_MS);
}

export function formatShopTime(d: Date): string {
  return d.toLocaleString("en-KE", {
    timeZone: "Africa/Nairobi",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatShopDate(d: Date): string {
  return d.toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });
}
