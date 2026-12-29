import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { getOwnedShop, getOwner, getOwnerShops, getSeller } from "@/lib/auth";
import { getTillSession } from "@/lib/session";
import { PinScreen } from "@/components/pos/PinScreen";
import { Till } from "@/components/pos/Till";
import { OpenTill } from "@/components/pos/OpenTill";
import { after } from "next/server";
import { retryEtims } from "@/lib/etims-sync";
import { setupTill } from "./actions";
import { getOwnerAccess } from "@/lib/billing-store";
import { formatShopDate } from "@/lib/time";
import { c2bUrls, lastTillPaymentAt } from "@/lib/till-payments";
import { tillConnection, tillProblem } from "@/lib/till-connection";

export default async function PosPage() {
  const till = await getTillSession();
  const owner = await getOwner();
  const tillShop = till ? await getOwnedShop(till.ownerId, till.shopId) : null;
  // A till set up under another Billie account is replaced when a different owner logs in here.
  const shop = tillShop && (!owner || owner.id === tillShop.ownerId) ? tillShop : null;

  // 1. This device is not a till yet (or not a till for the owner who is logged in).
  if (!shop) {
    if (!owner) {
      return (
        <Centered>
          <h1 className="text-xl font-semibold">This device is not set up as a till</h1>
          <p className="mt-2 text-sm text-slate-600">The shop owner needs to log in once on this device to set it up.</p>
          <Link href="/login" className="btn-primary mt-4">Owner log in</Link>
        </Centered>
      );
    }
    const shops = await getOwnerShops(owner.id);
    return (
      <Centered>
        <h1 className="text-xl font-semibold">Use this device as a till</h1>
        <p className="mt-2 text-sm text-slate-600">
          {shops.length > 1 ? "Which shop is this device in?" : "Cashiers will unlock it with their PIN."}
        </p>
        <div className="mt-4 space-y-2">
          {shops.map((s) => (
            <form key={s.id} action={setupTill}>
              <input type="hidden" name="shopId" value={s.id} />
              <button className="btn-primary w-full" type="submit">Set up till for {s.name}</button>
            </form>
          ))}
        </div>
        <Link href="/dashboard" className="mt-4 block text-sm text-teal-700">Back to dashboard</Link>
      </Centered>
    );
  }

  // The owner hasn't paid Billie and the grace period is over: no selling.
  const billing = await getOwnerAccess(shop.ownerId);
  if (billing && !billing.canUse) {
    return (
      <Centered>
        <h1 className="text-xl font-semibold">Billie is paused for {shop.name}</h1>
        <p className="mt-2 text-sm text-slate-600">
          The Billie subscription for this shop has not been paid. The owner can pay from the dashboard under Billing, and selling starts again straight away.
        </p>
        <Link href="/dashboard/billing" className="btn-primary mt-4">Owner: pay now</Link>
      </Centered>
    );
  }
  const billingNotice =
    billing?.state === "grace"
      ? `Billie payment is overdue. Selling stops on ${formatShopDate(billing.lockAt)} unless the owner pays.`
      : null;

  const seller = await getSeller();

  // 2. The till is locked: pick your name and enter your PIN.
  if (!seller) {
    const people = await db
      .select({ id: schema.staff.id, name: schema.staff.name })
      .from(schema.staff)
      .where(and(eq(schema.staff.shopId, shop.id), eq(schema.staff.active, true)))
      .orderBy(schema.staff.name);
    return <PinScreen shopName={shop.name} people={people} />;
  }

  // 3. Unlocked, but this person hasn't opened the till yet: count the float.
  if (!seller.shiftId) {
    return <OpenTill shopName={shop.name} sellerName={seller.name} />;
  }

  // 4. Selling. Catch up on any KRA invoices that are still waiting.
  if (shop.etimsEnabled) after(() => retryEtims(shop.id));
  const products = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      barcode: schema.products.barcode,
      priceCents: schema.products.priceCents,
      unit: schema.products.unit,
      category: schema.categories.name,
      stock: schema.stock.quantity,
      low: schema.stock.lowStockLevel,
    })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .leftJoin(schema.stock, and(eq(schema.stock.productId, schema.products.id), eq(schema.stock.shopId, shop.id)))
    .where(and(eq(schema.products.ownerId, shop.ownerId), eq(schema.products.active, true), isNull(schema.products.deletedAt)))
    .orderBy(schema.products.name);

  const tillNumber = (shop.mpesaType === "till" ? shop.mpesaTillNumber || shop.mpesaShortcode : shop.mpesaShortcode) || null;

  const tillWarning = shop.c2bRegisteredAt
    ? tillProblem(tillConnection(shop, c2bUrls(shop.id).confirmation), await lastTillPaymentAt(shop.id))
    : null;

  return (
    <Till
      shopName={shop.name}
      seller={{ name: seller.name, role: seller.role }}
      products={products.map((p) => ({ ...p, stock: p.stock === null ? null : Number(p.stock), low: Number(p.low ?? 0) }))}
      mpesaEnabled={shop.mpesaEnabled}
      cashierCanVoid={shop.cashierCanVoid}
      tillPay={shop.c2bRegisteredAt ? { number: tillNumber, problem: tillWarning } : null}
      tillNumber={tillNumber}
      billingNotice={billingNotice}
      receiptHeader={{ name: shop.name, location: shop.location, phone: shop.phone, kraPin: shop.kraPin, footer: shop.receiptFooter }}
    />
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-sm text-center">
        <div className="mb-3 text-2xl font-bold text-teal-700">Billie</div>
        {children}
      </div>
    </main>
  );
}
