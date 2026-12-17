"use server";
import { createHash, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { clearCookie, setOwnerSession } from "@/lib/session";
import { str, type FormState } from "@/lib/form";
import { isAdminEmail } from "@/lib/billing-store";

const signupSchema = z.object({
  name: z.string().min(2, "Enter your name"),
  businessName: z.string().min(2, "Enter your business name"),
  shopName: z.string().min(2, "Enter your shop's name"),
  email: z.email("Enter a valid email").transform((e) => e.toLowerCase()),
  phone: z.string().optional(),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function signup(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse({
    name: str(fd, "name"),
    businessName: str(fd, "businessName"),
    shopName: str(fd, "shopName"),
    email: str(fd, "email"),
    phone: str(fd, "phone") || undefined,
    password: str(fd, "password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  const [existing] = await db.select({ id: schema.owners.id }).from(schema.owners).where(eq(schema.owners.email, d.email));
  if (existing) return { error: "An account with this email already exists. Log in instead." };

  const ownerId = await db.transaction(async (tx) => {
    const [o] = await tx.insert(schema.owners).values({
      name: d.name,
      businessName: d.businessName,
      email: d.email,
      phone: d.phone,
      passwordHash: await bcrypt.hash(d.password, 10),
    });
    await tx.insert(schema.shops).values({ ownerId: o.insertId, name: d.shopName });
    return o.insertId;
  });

  await setOwnerSession({ ownerId });
  redirect("/dashboard");
}

export async function login(_: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email").toLowerCase();
  const password = str(fd, "password");
  const [owner] = await db.select().from(schema.owners).where(eq(schema.owners.email, email));
  if (!owner || !(await bcrypt.compare(password, owner.passwordHash))) {
    return { error: "Wrong email or password" };
  }
  await setOwnerSession({ ownerId: owner.id });
  // Back to the page that sent them here (only pages on this site).
  const next = str(fd, "next");
  redirect(/^\/(admin|dashboard)(\/[\w\-/?=&]*)?$/.test(next) ? next : "/dashboard");
}

export async function logout() {
  await clearCookie("owner");
  redirect("/login");
}

/**
 * Lets Billie's admin back in without email: only works while BILLIE_ADMIN_RESET_CODE is set
 * in the hosting settings (so only someone with hosting access can use it), and only for
 * emails in BILLIE_ADMIN_EMAILS. Creates the admin's account if it doesn't exist yet.
 */
export async function adminReset(_: FormState, fd: FormData): Promise<FormState> {
  const expected = (process.env.BILLIE_ADMIN_RESET_CODE ?? "").trim();
  if (expected.length < 12) return { error: "Resetting is switched off. Set BILLIE_ADMIN_RESET_CODE (at least 12 characters) in the hosting settings, then redeploy." };
  const code = str(fd, "code");
  const a = createHash("sha256").update(code).digest();
  const b = createHash("sha256").update(expected).digest();
  if (!timingSafeEqual(a, b)) {
    await new Promise((r) => setTimeout(r, 1500));
    return { error: "That reset code is wrong" };
  }
  const email = str(fd, "email").toLowerCase();
  if (!isAdminEmail(email)) return { error: "That email is not in BILLIE_ADMIN_EMAILS" };
  const password = str(fd, "password");
  if (password.length < 8) return { error: "Password must be at least 8 characters" };
  const passwordHash = await bcrypt.hash(password, 10);
  const [existing] = await db.select({ id: schema.owners.id }).from(schema.owners).where(eq(schema.owners.email, email));
  let ownerId: number;
  if (existing) {
    await db.update(schema.owners).set({ passwordHash }).where(eq(schema.owners.id, existing.id));
    ownerId = existing.id;
  } else {
    ownerId = await db.transaction(async (tx) => {
      const [o] = await tx.insert(schema.owners).values({ name: "Billie admin", businessName: "Billie", email, passwordHash, plan: "free" });
      await tx.insert(schema.shops).values({ ownerId: o.insertId, name: "Billie" });
      return o.insertId;
    });
  }
  await setOwnerSession({ ownerId });
  redirect("/admin");
}
