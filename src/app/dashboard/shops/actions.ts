"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireOwner } from "@/lib/auth";
import { setCurrentShop } from "@/lib/current-shop";
import { str, type FormState } from "@/lib/form";
import { encrypt } from "@/lib/crypto";

function fields(fd: FormData) {
  return {
    name: str(fd, "name"),
    location: str(fd, "location") || null,
    phone: str(fd, "phone") || null,
    kraPin: str(fd, "kraPin").toUpperCase() || null,
    receiptFooter: str(fd, "receiptFooter") || null,
  };
}

export async function addShop(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireOwner();
  const f = fields(fd);
  if (!f.name) return { error: "Enter the shop name" };
  const [res] = await db.insert(schema.shops).values({ ownerId: owner.id, ...f });
  await setCurrentShop(res.insertId);
  revalidatePath("/dashboard", "layout");
  return { ok: `${f.name} added. Products are shared across your shops; stock is kept per shop.` };
}

export async function updateShop(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireOwner();
  const f = fields(fd);
  if (!f.name) return { error: "Enter the shop name" };
  if (f.kraPin && !/^[AP]\d{9}[A-Z]$/.test(f.kraPin)) return { error: "KRA PIN looks wrong. It should look like A123456789B." };
  await db
    .update(schema.shops)
    .set(f)
    .where(and(eq(schema.shops.id, Number(fd.get("id"))), eq(schema.shops.ownerId, owner.id)));
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/shops");
}

export async function updateMpesa(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireOwner();
  const id = Number(fd.get("id"));
  const [shop] = await db.select().from(schema.shops).where(and(eq(schema.shops.id, id), eq(schema.shops.ownerId, owner.id)));
  if (!shop) return { error: "Shop not found" };

  const enabled = fd.get("mpesaEnabled") === "on";
  const type = str(fd, "mpesaType") === "paybill" ? "paybill" : "till";
  const env = str(fd, "mpesaEnv") === "production" ? "production" : "sandbox";
  const shortcode = str(fd, "mpesaShortcode");
  const till = str(fd, "mpesaTillNumber");
  const key = str(fd, "consumerKey");
  const secret = str(fd, "consumerSecret");
  const passkey = str(fd, "passkey");

  if (enabled) {
    if (!/^\d{5,7}$/.test(shortcode)) return { error: "Enter the business short code (5 to 7 digits)" };
    if (type === "till" && till && !/^\d{5,8}$/.test(till)) return { error: "The till number should be 5 to 8 digits" };
    if (!(key || shop.mpesaConsumerKeyEnc) || !(secret || shop.mpesaConsumerSecretEnc) || !(passkey || shop.mpesaPasskeyEnc)) {
      return { error: "Enter the consumer key, consumer secret and passkey from the Safaricom developer portal" };
    }
  }

  await db
    .update(schema.shops)
    .set({
      mpesaEnabled: enabled,
      mpesaEnv: env,
      mpesaType: type,
      mpesaShortcode: shortcode || null,
      mpesaTillNumber: till || null,
      ...(key ? { mpesaConsumerKeyEnc: encrypt(key) } : {}),
      ...(secret ? { mpesaConsumerSecretEnc: encrypt(secret) } : {}),
      ...(passkey ? { mpesaPasskeyEnc: encrypt(passkey) } : {}),
    })
    .where(eq(schema.shops.id, id));
  revalidatePath(`/dashboard/shops/${id}`);
  return { ok: enabled ? "M-Pesa settings saved. Cashiers can now send payment prompts." : "M-Pesa prompts are turned off for this shop." };
}
