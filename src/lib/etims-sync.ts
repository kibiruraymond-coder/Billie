import "server-only";
import { and, eq, inArray, lt, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "./crypto";
import {
  buildItemPayload,
  buildSalePayload,
  etimsCall,
  EtimsError,
  itemCode,
  type EtimsCreds,
  type EtimsLine,
} from "./etims";

type Shop = typeof schema.shops.$inferSelect;

export function shopEtimsCreds(shop: Shop): EtimsCreds | null {
  if (!shop.etimsEnabled || !shop.kraPin || !shop.etimsCmcKeyEnc) return null;
  return { env: shop.etimsEnv, tin: shop.kraPin, branchId: shop.etimsBranchId, cmcKey: decrypt(shop.etimsCmcKeyEnc) };
}

/** Registers this device with KRA and stores the key KRA returns. */
export async function initEtimsDevice(shop: Shop) {
  if (!shop.kraPin) throw new EtimsError("Add the shop's KRA PIN first");
  if (!shop.etimsDeviceSerial) throw new EtimsError("Enter the device serial number KRA gave you");
  const data = await etimsCall<{ info?: { cmcKey?: string; sdcId?: string; sdicId?: string; mrcNo?: string } }>(
    { env: shop.etimsEnv, tin: shop.kraPin, branchId: shop.etimsBranchId },
    "/selectInitOsdcInfo",
    { tin: shop.kraPin, bhfId: shop.etimsBranchId, dvcSrlNo: shop.etimsDeviceSerial },
  );
  const info = data?.info ?? (data as { cmcKey?: string; sdcId?: string; sdicId?: string; mrcNo?: string });
  if (!info?.cmcKey) throw new EtimsError("KRA did not return a device key. Check the PIN, branch and serial number.");
  await db
    .update(schema.shops)
    .set({ etimsCmcKeyEnc: encrypt(info.cmcKey), etimsSdcId: info.sdcId ?? info.sdicId ?? null, etimsMrcNo: info.mrcNo ?? null })
    .where(eq(schema.shops.id, shop.id));
}

async function linesFor(shop: Shop, saleId: number): Promise<EtimsLine[]> {
  const rows = await db
    .select({ item: schema.saleItems, product: schema.products, code: schema.etimsItems.itemCode })
    .from(schema.saleItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.saleItems.productId))
    .leftJoin(
      schema.etimsItems,
      and(eq(schema.etimsItems.productId, schema.saleItems.productId), eq(schema.etimsItems.shopId, shop.id)),
    )
    .where(eq(schema.saleItems.saleId, saleId))
    .orderBy(schema.saleItems.id);
  return rows.map(({ item, product, code }) => ({
    itemCode: code ?? itemCode(product.id, product.unit),
    itemClass: product.kraItemClass || shop.etimsDefaultItemClass || "",
    name: item.name,
    barcode: product.barcode,
    unit: product.unit,
    quantity: item.quantity,
    unitPriceCents: item.unitPriceCents,
    lineTotalCents: item.lineTotalCents,
    taxType: item.taxType,
    _productId: product.id,
    _registered: !!code,
  })) as (EtimsLine & { _productId: number; _registered: boolean })[];
}

/** KRA needs each product registered once per branch before it can appear on an invoice. */
async function registerItems(shop: Shop, creds: EtimsCreds, lines: (EtimsLine & { _productId?: number; _registered?: boolean })[]) {
  for (const l of lines) {
    if (l._registered) continue;
    if (!/^\d{10}$/.test(l.itemClass)) {
      throw new EtimsError(`${l.name} needs a KRA item classification code (set a default in Shop settings)`);
    }
    await etimsCall(creds, "/saveItem", buildItemPayload(creds.tin, creds.branchId, l));
    await db
      .insert(schema.etimsItems)
      .values({ shopId: shop.id, productId: l._productId!, itemCode: l.itemCode })
      .onDuplicateKeyUpdate({ set: { itemCode: l.itemCode } });
  }
}

/** cash, mpesa, or mixed for a split payment. */
async function salePaymentMethod(saleId: number) {
  const pays = await db.select({ method: schema.payments.method }).from(schema.payments).where(eq(schema.payments.saleId, saleId));
  const methods = new Set(pays.map((p) => p.method));
  return methods.size > 1 ? ("mixed" as const) : (pays[0]?.method ?? "cash");
}

export async function submitSaleToEtims(saleId: number) {
  const [sale] = await db.select().from(schema.sales).where(eq(schema.sales.id, saleId));
  if (!sale || sale.etimsStatus === "none" || sale.etimsStatus === "sent" || !sale.etimsInvoiceNo) return;
  const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.id, sale.shopId));
  const creds = shopEtimsCreds(shop);
  try {
    if (!creds) throw new EtimsError("eTIMS is not connected for this shop");
    const lines = await linesFor(shop, saleId);
    await registerItems(shop, creds, lines);
    const paymentMethod = await salePaymentMethod(saleId);
    const data = await etimsCall<{ curRcptNo?: number; totRcptNo?: number; intrlData?: string; rcptSign?: string; sdcDateTime?: string }>(
      creds,
      "/saveTrnsSalesOsdc",
      buildSalePayload({
        tin: creds.tin,
        branchId: creds.branchId,
        invoiceNo: sale.etimsInvoiceNo,
        kind: "sale",
        paymentMethod,
        date: sale.createdAt,
        sellerName: sale.sellerName,
        shopName: shop.name,
        shopAddress: shop.location,
        footer: shop.receiptFooter,
        lines,
      }),
    );
    await db
      .update(schema.sales)
      .set({
        etimsStatus: "sent",
        etimsReceiptNo: data?.curRcptNo ?? null,
        etimsTotalReceiptNo: data?.totRcptNo ?? null,
        etimsInternalData: data?.intrlData ?? null,
        etimsSignature: data?.rcptSign ?? null,
        etimsSdcTime: data?.sdcDateTime ?? null,
        etimsError: null,
        etimsAttempts: sale.etimsAttempts + 1,
      })
      .where(eq(schema.sales.id, saleId));
  } catch (e) {
    await db
      .update(schema.sales)
      .set({ etimsStatus: "failed", etimsError: String((e as Error).message).slice(0, 255), etimsAttempts: sale.etimsAttempts + 1 })
      .where(eq(schema.sales.id, saleId));
  }
}

export async function submitCreditNoteToEtims(saleId: number) {
  const [sale] = await db.select().from(schema.sales).where(eq(schema.sales.id, saleId));
  if (!sale || sale.etimsVoidStatus === "none" || sale.etimsVoidStatus === "sent") return;
  // The original sale must reach KRA first.
  if (sale.etimsStatus !== "sent") return;
  const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.id, sale.shopId));
  const creds = shopEtimsCreds(shop);
  try {
    if (!creds) throw new EtimsError("eTIMS is not connected for this shop");
    const lines = await linesFor(shop, saleId);
    const paymentMethod = await salePaymentMethod(saleId);
    await etimsCall(
      creds,
      "/saveTrnsSalesOsdc",
      buildSalePayload({
        tin: creds.tin,
        branchId: creds.branchId,
        invoiceNo: sale.etimsCreditInvoiceNo!,
        originalInvoiceNo: sale.etimsInvoiceNo!,
        kind: "credit",
        paymentMethod,
        date: sale.voidedAt ?? new Date(),
        sellerName: sale.voidedBy ?? sale.sellerName,
        shopName: shop.name,
        shopAddress: shop.location,
        footer: shop.receiptFooter,
        lines,
      }),
    );
    await db.update(schema.sales).set({ etimsVoidStatus: "sent" }).where(eq(schema.sales.id, saleId));
  } catch (e) {
    await db
      .update(schema.sales)
      .set({
        etimsVoidStatus: "failed",
        etimsError: `Credit note: ${(e as Error).message}`.slice(0, 255),
        etimsAttempts: sale.etimsAttempts + 1,
      })
      .where(eq(schema.sales.id, saleId));
  }
}

/** Sends anything still waiting (for example after an internet cut). Safe to call often. */
export async function retryEtims(shopId: number, limit = 10) {
  const due = await db
    .select({ id: schema.sales.id })
    .from(schema.sales)
    .where(
      and(
        eq(schema.sales.shopId, shopId),
        or(inArray(schema.sales.etimsStatus, ["pending", "failed"]), inArray(schema.sales.etimsVoidStatus, ["pending", "failed"])),
        lt(schema.sales.etimsAttempts, 20),
      ),
    )
    .orderBy(schema.sales.id)
    .limit(limit);
  for (const { id } of due) {
    await submitSaleToEtims(id);
    await submitCreditNoteToEtims(id);
  }
}
