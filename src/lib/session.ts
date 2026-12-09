import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

// Three cookies:
//  billie_owner  – the owner is signed in to the back office
//  billie_till   – this device is set up as the till for one shop (lasts a year)
//  billie_staff  – a cashier/manager has unlocked the till with their PIN

const OWNER = "billie_owner";
const TILL = "billie_till";
const STAFF = "billie_staff";

function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return new TextEncoder().encode(s);
}

async function sign(payload: Record<string, unknown>, maxAgeSec: number) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + maxAgeSec)
    .sign(key());
}

async function read<T>(name: string): Promise<T | null> {
  const token = (await cookies()).get(name)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload as T;
  } catch {
    return null;
  }
}

async function write(name: string, payload: Record<string, unknown>, maxAgeSec: number) {
  (await cookies()).set(name, await sign(payload, maxAgeSec), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSec,
  });
}

const DAY = 24 * 60 * 60;

export type OwnerSession = { ownerId: number };
export type TillSession = { shopId: number; ownerId: number };
export type StaffSession = { staffId: number; shopId: number };

export const getOwnerSession = () => read<OwnerSession>(OWNER);
export const setOwnerSession = (s: OwnerSession) => write(OWNER, s, 30 * DAY);
export const getTillSession = () => read<TillSession>(TILL);
export const setTillSession = (s: TillSession) => write(TILL, s, 365 * DAY);
export const getStaffSession = () => read<StaffSession>(STAFF);
export const setStaffSession = (s: StaffSession) => write(STAFF, s, 14 * 60 * 60);

export async function clearCookie(name: "owner" | "till" | "staff") {
  (await cookies()).delete({ owner: OWNER, till: TILL, staff: STAFF }[name]);
}
