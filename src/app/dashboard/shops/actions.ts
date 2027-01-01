"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireWritableOwner } from "@/lib/auth";
import { setCurrentShop } from "@/lib/current-shop";
import { str, type FormState } from "@/lib/form";
import { encrypt } from "@/lib/crypto";
import { initEtimsDevice } from "@/lib/etims-sync";
import { registerTillPayments, tillAddressProblem } from "@/lib/till-payments";
import { SaleError } from "@/lib/sales";

function fields(fd: FormData) {
  return {
    name: str(fd, "name"),
    location: str(fd, "location") || null,
    phone: str(fd, "phone") || null,
    kraPin: str(fd, "kraPin").toUpperCase() || null,
    receiptFooter: str(fd, "receiptFooter") || null,
    cashierCanVoid: fd.get("cashierCanVoid") === "on",
  };
}

export async function addShop(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const f = fields(fd);
  if (!f.name) return { error: "Enter the shop name" };
  const [res] = await db.insert(schema.shops).values({ ownerId: owner.id, ...f });
  await setCurrentShop(res.insertId);
  revalidatePath("/dashboard", "layout");
  return { ok: `${f.name} added. Products are shared across your shops; stock is kept per shop.` };
}

export async function updateShop(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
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
  const owner = await requireWritableOwner();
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

export async function updateEtims(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const id = Number(fd.get("id"));
  const [shop] = await db.select().from(schema.shops).where(and(eq(schema.shops.id, id), eq(schema.shops.ownerId, owner.id)));
  if (!shop) return { error: "Shop not found" };
  const enabled = fd.get("etimsEnabled") === "on";
  const env = str(fd, "etimsEnv") === "production" ? "production" : "sandbox";
  const branchId = str(fd, "etimsBranchId") || "00";
  const serial = str(fd, "etimsDeviceSerial");
  const itemClass = str(fd, "etimsDefaultItemClass");
  if (!/^\d{2}$/.test(branchId)) return { error: "The branch ID is 2 digits, usually 00" };
  if (itemClass && !/^\d{10}$/.test(itemClass)) return { error: "The KRA item class code has 10 digits" };
  if (enabled && !shop.kraPin) return { error: "Save the shop's KRA PIN above first" };
  if (enabled && !serial) return { error: "Enter the device serial number from your eTIMS registration" };

  const changedDevice = serial !== shop.etimsDeviceSerial || env !== shop.etimsEnv || branchId !== shop.etimsBranchId;
  await db
    .update(schema.shops)
    .set({
      etimsEnabled: enabled,
      etimsEnv: env,
      etimsBranchId: branchId,
      etimsDeviceSerial: serial || null,
      etimsDefaultItemClass: itemClass || null,
      ...(changedDevice ? { etimsCmcKeyEnc: null, etimsSdcId: null, etimsMrcNo: null } : {}),
    })
    .where(eq(schema.shops.id, id));
  revalidatePath(`/dashboard/shops/${id}`);

  if (!enabled) return { ok: "eTIMS is turned off for this shop." };
  const [fresh] = await db.select().from(schema.shops).where(eq(schema.shops.id, id));
  if (fresh.etimsCmcKeyEnc) return { ok: "eTIMS settings saved." };
  try {
    await initEtimsDevice(fresh);
    revalidatePath(`/dashboard/shops/${id}`);
    return { ok: "Connected to KRA eTIMS. New sales will be sent to KRA automatically." };
  } catch (e) {
    return { error: `Saved, but connecting to KRA failed: ${(e as Error).message}` };
  }
}

/** Gives Safaricom Billie's address for payments made straight to the till (C2B). */
export async function registerTillPaymentsAction(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const id = Number(fd.get("id"));
  const [shop] = await db.select().from(schema.shops).where(and(eq(schema.shops.id, id), eq(schema.shops.ownerId, owner.id)));
  if (!shop) return { error: "Shop not found" };
  try {
    await registerTillPayments(shop);
  } catch (e) {
    if (e instanceof SaleError) return { error: `Safaricom said: ${e.message}` };
    throw e;
  }
  revalidatePath(`/dashboard/shops/${id}`);
  const problem = await tillAddressProblem(id);
  if (problem) return { error: `Connected with Safaricom, but: ${problem}` };
  return { ok: "Connected. Payments made straight to your till will now show on the till with the customer's name." };
}

/** Checks that payment notices can get through to Billie. Changes nothing. */
export async function checkTillAddressAction(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const id = Number(fd.get("id"));
  const [shop] = await db.select({ id: schema.shops.id }).from(schema.shops).where(and(eq(schema.shops.id, id), eq(schema.shops.ownerId, owner.id)));
  if (!shop) return { error: "Shop not found" };
  const problem = await tillAddressProblem(id);
  if (problem) return { error: problem };
  return { ok: "No block found: Billie's address answers from outside. To be sure, pay KES 10 to the till and watch the till screen." };
}
