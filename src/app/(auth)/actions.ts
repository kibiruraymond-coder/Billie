"use server";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { clearCookie, setOwnerSession } from "@/lib/session";
import { str, type FormState } from "@/lib/form";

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
