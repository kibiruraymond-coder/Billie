import {
  mysqlTable,
  int,
  varchar,
  text,
  boolean,
  timestamp,
  decimal,
  mysqlEnum,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

// Money is stored as whole cents (int) so totals never drift from rounding.
// Quantities are decimals so products sold by kg or litre work.

export const owners = mysqlTable(
  "owners",
  {
    id: int("id").autoincrement().primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    businessName: varchar("business_name", { length: 160 }).notNull(),
    email: varchar("email", { length: 190 }).notNull(),
    phone: varchar("phone", { length: 20 }),
    passwordHash: varchar("password_hash", { length: 100 }).notNull(),
    // What the owner pays Billie (see src/lib/billing.ts).
    // none = not chosen yet, try_to_buy = cheaper first months that count toward buying.
    plan: mysqlEnum("plan", ["none", "monthly", "try_to_buy", "owned", "free"]).notNull().default("none"),
    // Billie works until this time, then a grace period, then the account is read-only.
    // Null for a new account: counted from createdAt.
    paidUntil: timestamp("paid_until"),
    trialMonthsPaid: int("trial_months_paid").notNull().default(0),
    // Paid on try-to-buy months, taken off the price when they buy Billie.
    buyCreditCents: int("buy_credit_cents").notNull().default(0),
    // Set when Billie's admin pauses the account by hand: read-only until unpaused, whatever is paid.
    pausedAt: timestamp("paused_at"),
    // Billie admin's private notes about this customer. Owners never see it.
    adminNote: text("admin_note"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("owners_email_uq").on(t.email)],
);

/** Payments owners make to Billie itself (not their customers' payments). */
export const billingPayments = mysqlTable(
  "billing_payments",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("owner_id").notNull(),
    // months = subscription months, buy = buying Billie outright, year = yearly fee after buying
    kind: mysqlEnum("kind", ["months", "buy", "year"]).notNull(),
    units: int("units").notNull().default(1),
    amountCents: int("amount_cents").notNull(),
    method: mysqlEnum("method", ["mpesa", "manual"]).notNull(),
    status: mysqlEnum("status", ["pending", "paid", "failed"]).notNull().default("pending"),
    checkoutRequestId: varchar("checkout_request_id", { length: 80 }),
    phone: varchar("phone", { length: 20 }),
    mpesaCode: varchar("mpesa_code", { length: 32 }),
    resultDesc: varchar("result_desc", { length: 255 }),
    note: varchar("note", { length: 255 }),
    recordedBy: varchar("recorded_by", { length: 120 }),
    paidUntilAfter: timestamp("paid_until_after"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    paidAt: timestamp("paid_at"),
  },
  (t) => [
    index("billing_owner_idx").on(t.ownerId, t.createdAt),
    uniqueIndex("billing_checkout_uq").on(t.checkoutRequestId),
  ],
);

/** Billie's own settings (one row, id 1): the M-Pesa account owners pay into. */
export const platformSettings = mysqlTable("platform_settings", {
  id: int("id").primaryKey(),
  mpesaEnv: mysqlEnum("mpesa_env", ["sandbox", "production"]).notNull().default("sandbox"),
  mpesaType: mysqlEnum("mpesa_type", ["paybill", "till"]).notNull().default("till"),
  mpesaShortcode: varchar("mpesa_shortcode", { length: 20 }),
  mpesaTillNumber: varchar("mpesa_till_number", { length: 20 }),
  mpesaConsumerKeyEnc: text("mpesa_consumer_key_enc"),
  mpesaConsumerSecretEnc: text("mpesa_consumer_secret_enc"),
  mpesaPasskeyEnc: text("mpesa_passkey_enc"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const shops = mysqlTable(
  "shops",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("owner_id").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    location: varchar("location", { length: 160 }),
    phone: varchar("phone", { length: 20 }),
    kraPin: varchar("kra_pin", { length: 20 }),
    receiptFooter: varchar("receipt_footer", { length: 255 }),
    nextReceiptNo: int("next_receipt_no").notNull().default(1),
    // When on, cashiers can void their own sales from the till without a manager's PIN.
    cashierCanVoid: boolean("cashier_can_void").notNull().default(true),
    // M-Pesa (Daraja) settings. Secrets are stored encrypted (see src/lib/crypto.ts).
    mpesaEnabled: boolean("mpesa_enabled").notNull().default(false),
    mpesaEnv: mysqlEnum("mpesa_env", ["sandbox", "production"]).notNull().default("sandbox"),
    mpesaType: mysqlEnum("mpesa_type", ["paybill", "till"]).notNull().default("till"),
    mpesaShortcode: varchar("mpesa_shortcode", { length: 20 }),
    mpesaTillNumber: varchar("mpesa_till_number", { length: 20 }),
    mpesaConsumerKeyEnc: text("mpesa_consumer_key_enc"),
    mpesaConsumerSecretEnc: text("mpesa_consumer_secret_enc"),
    mpesaPasskeyEnc: text("mpesa_passkey_enc"),
    // Set once Safaricom has our C2B address, so payments made straight to the till reach Billie.
    c2bRegisteredAt: timestamp("c2b_registered_at"),
    c2bRegisteredUrl: varchar("c2b_registered_url", { length: 255 }),
    // Mode, store number and till it was connected for (lib/till-connection.ts). Null for older connections.
    c2bRegisteredFor: varchar("c2b_registered_for", { length: 64 }),
    // KRA eTIMS (OSCU) settings
    etimsEnabled: boolean("etims_enabled").notNull().default(false),
    etimsEnv: mysqlEnum("etims_env", ["sandbox", "production"]).notNull().default("sandbox"),
    etimsBranchId: varchar("etims_branch_id", { length: 2 }).notNull().default("00"),
    etimsDeviceSerial: varchar("etims_device_serial", { length: 100 }),
    etimsCmcKeyEnc: text("etims_cmc_key_enc"),
    etimsSdcId: varchar("etims_sdc_id", { length: 40 }),
    etimsMrcNo: varchar("etims_mrc_no", { length: 40 }),
    etimsDefaultItemClass: varchar("etims_default_item_class", { length: 10 }),
    // eTIMS invoice numbers run in one sequence per branch, for sales and credit notes.
    etimsNextInvoiceNo: int("etims_next_invoice_no").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("shops_owner_idx").on(t.ownerId)],
);

export const staff = mysqlTable(
  "staff",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("owner_id").notNull(),
    shopId: int("shop_id").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    role: mysqlEnum("role", ["manager", "cashier"]).notNull().default("cashier"),
    pinHash: varchar("pin_hash", { length: 100 }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("staff_shop_idx").on(t.shopId)],
);

/**
 * A shift: one person's time on the till, from opening it with a cash float
 * to closing it with a cash count. staffId is null when the owner sells.
 */
export const shifts = mysqlTable(
  "shifts",
  {
    id: int("id").autoincrement().primaryKey(),
    shopId: int("shop_id").notNull(),
    staffId: int("staff_id"),
    sellerName: varchar("seller_name", { length: 120 }).notNull(),
    openingFloatCents: int("opening_float_cents").notNull().default(0),
    openedAt: timestamp("opened_at").defaultNow().notNull(),
    closedAt: timestamp("closed_at"),
    // Filled in when the till is closed.
    countedCashCents: int("counted_cash_cents"),
    expectedCashCents: int("expected_cash_cents"),
    closedBy: varchar("closed_by", { length: 120 }),
    closeNote: varchar("close_note", { length: 255 }),
  },
  (t) => [index("shifts_shop_opened_idx").on(t.shopId, t.openedAt)],
);

export const categories = mysqlTable(
  "categories",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("owner_id").notNull(),
    name: varchar("name", { length: 80 }).notNull(),
  },
  (t) => [uniqueIndex("categories_owner_name_uq").on(t.ownerId, t.name)],
);

export const products = mysqlTable(
  "products",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("owner_id").notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    barcode: varchar("barcode", { length: 64 }),
    categoryId: int("category_id"),
    unit: mysqlEnum("unit", ["piece", "kg", "litre", "pack"]).notNull().default("piece"),
    priceCents: int("price_cents").notNull(),
    costCents: int("cost_cents").notNull().default(0),
    // Tax type used for KRA eTIMS later: vat16 = standard VAT, zero = zero-rated, exempt.
    taxType: mysqlEnum("tax_type", ["vat16", "zero", "exempt"]).notNull().default("vat16"),
    // KRA item classification code (10 digits); falls back to the shop's default.
    kraItemClass: varchar("kra_item_class", { length: 10 }),
    active: boolean("active").notNull().default(true),
    // Set when the owner deletes a product that has sales history: kept so old
    // receipts and reports stay right, but hidden everywhere else.
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("products_owner_idx").on(t.ownerId),
    uniqueIndex("products_owner_barcode_uq").on(t.ownerId, t.barcode),
  ],
);

export const stock = mysqlTable(
  "stock",
  {
    shopId: int("shop_id").notNull(),
    productId: int("product_id").notNull(),
    quantity: decimal("quantity", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    lowStockLevel: decimal("low_stock_level", { precision: 12, scale: 3, mode: "number" })
      .notNull()
      .default(0),
  },
  (t) => [primaryKey({ columns: [t.shopId, t.productId] })],
);

export const stockMovements = mysqlTable(
  "stock_movements",
  {
    id: int("id").autoincrement().primaryKey(),
    shopId: int("shop_id").notNull(),
    productId: int("product_id").notNull(),
    change: decimal("change", { precision: 12, scale: 3, mode: "number" }).notNull(),
    reason: mysqlEnum("reason", ["sale", "receive", "adjust", "void"]).notNull(),
    saleId: int("sale_id"),
    // Buying price per unit for a delivery ("receive").
    unitCostCents: int("unit_cost_cents"),
    purchaseOrderId: int("purchase_order_id"),
    note: varchar("note", { length: 255 }),
    byName: varchar("by_name", { length: 120 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("movements_shop_product_idx").on(t.shopId, t.productId)],
);

/** Every edit to a product's name, prices or barcode, for the products report. */
export const productChanges = mysqlTable(
  "product_changes",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerId: int("owner_id").notNull(),
    productId: int("product_id").notNull(),
    field: mysqlEnum("field", ["name", "price", "cost", "barcode", "active"]).notNull(),
    oldValue: varchar("old_value", { length: 190 }),
    newValue: varchar("new_value", { length: 190 }),
    byName: varchar("by_name", { length: 120 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("product_changes_product_idx").on(t.productId, t.createdAt)],
);

/** A list of products, quantities and buying prices from one supplier, received all at once. */
export const purchaseOrders = mysqlTable(
  "purchase_orders",
  {
    id: int("id").autoincrement().primaryKey(),
    shopId: int("shop_id").notNull(),
    supplier: varchar("supplier", { length: 160 }),
    reference: varchar("reference", { length: 80 }),
    note: varchar("note", { length: 255 }),
    status: mysqlEnum("status", ["draft", "received"]).notNull().default("draft"),
    totalCents: int("total_cents").notNull().default(0),
    createdBy: varchar("created_by", { length: 120 }).notNull(),
    receivedBy: varchar("received_by", { length: 120 }),
    receivedAt: timestamp("received_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("purchase_orders_shop_idx").on(t.shopId, t.createdAt)],
);

export const purchaseOrderLines = mysqlTable(
  "purchase_order_lines",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("order_id").notNull(),
    productId: int("product_id").notNull(),
    quantity: decimal("quantity", { precision: 12, scale: 3, mode: "number" }).notNull(),
    unitCostCents: int("unit_cost_cents").notNull(),
    lineTotalCents: int("line_total_cents").notNull(),
  },
  (t) => [index("purchase_order_lines_order_idx").on(t.orderId)],
);

export const sales = mysqlTable(
  "sales",
  {
    id: int("id").autoincrement().primaryKey(),
    shopId: int("shop_id").notNull(),
    receiptNo: int("receipt_no").notNull(),
    staffId: int("staff_id"),
    sellerName: varchar("seller_name", { length: 120 }).notNull(),
    subtotalCents: int("subtotal_cents").notNull(),
    discountCents: int("discount_cents").notNull().default(0),
    totalCents: int("total_cents").notNull(),
    paidCents: int("paid_cents").notNull(),
    changeCents: int("change_cents").notNull().default(0),
    status: mysqlEnum("status", ["completed", "voided"]).notNull().default("completed"),
    voidedAt: timestamp("voided_at"),
    voidedBy: varchar("voided_by", { length: 120 }),
    voidReason: varchar("void_reason", { length: 255 }),
    // KRA eTIMS: "none" when the shop doesn't use eTIMS.
    etimsStatus: mysqlEnum("etims_status", ["none", "pending", "sent", "failed"]).notNull().default("none"),
    etimsInvoiceNo: int("etims_invoice_no"),
    etimsCreditInvoiceNo: int("etims_credit_invoice_no"),
    etimsReceiptNo: int("etims_receipt_no"),
    etimsTotalReceiptNo: int("etims_total_receipt_no"),
    etimsInternalData: varchar("etims_internal_data", { length: 100 }),
    etimsSignature: varchar("etims_signature", { length: 100 }),
    etimsSdcTime: varchar("etims_sdc_time", { length: 20 }),
    etimsError: varchar("etims_error", { length: 255 }),
    etimsAttempts: int("etims_attempts").notNull().default(0),
    // Credit note sent to KRA when a sale is voided
    etimsVoidStatus: mysqlEnum("etims_void_status", ["none", "pending", "sent", "failed"]).notNull().default("none"),
    // The cashier's shift (open till to close till) this sale belongs to.
    shiftId: int("shift_id"),
    // Set when a sale was made offline and synced later; stops double-saving.
    clientId: varchar("client_id", { length: 64 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("sales_shop_receipt_uq").on(t.shopId, t.receiptNo),
    uniqueIndex("sales_shop_client_uq").on(t.shopId, t.clientId),
    index("sales_shop_created_idx").on(t.shopId, t.createdAt),
    index("sales_shift_idx").on(t.shiftId),
  ],
);

export const saleItems = mysqlTable(
  "sale_items",
  {
    id: int("id").autoincrement().primaryKey(),
    saleId: int("sale_id").notNull(),
    productId: int("product_id").notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    quantity: decimal("quantity", { precision: 12, scale: 3, mode: "number" }).notNull(),
    unitPriceCents: int("unit_price_cents").notNull(),
    unitCostCents: int("unit_cost_cents").notNull().default(0),
    lineTotalCents: int("line_total_cents").notNull(),
    taxType: mysqlEnum("tax_type", ["vat16", "zero", "exempt"]).notNull(),
  },
  (t) => [index("sale_items_sale_idx").on(t.saleId)],
);

export const payments = mysqlTable(
  "payments",
  {
    id: int("id").autoincrement().primaryKey(),
    saleId: int("sale_id").notNull(),
    method: mysqlEnum("method", ["cash", "mpesa"]).notNull(),
    amountCents: int("amount_cents").notNull(),
    reference: varchar("reference", { length: 64 }),
    phone: varchar("phone", { length: 20 }),
    // true when the cashier typed an M-Pesa code instead of using the phone prompt
    manual: boolean("manual").notNull().default(false),
    // Name Safaricom gave for a payment made straight to the till (C2B)
    payerName: varchar("payer_name", { length: 120 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("payments_sale_idx").on(t.saleId)],
);

export const mpesaRequests = mysqlTable(
  "mpesa_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    shopId: int("shop_id").notNull(),
    checkoutRequestId: varchar("checkout_request_id", { length: 80 }).notNull(),
    merchantRequestId: varchar("merchant_request_id", { length: 80 }),
    phone: varchar("phone", { length: 20 }).notNull(),
    amountCents: int("amount_cents").notNull(),
    // Cash the customer already gave when the rest is paid by this prompt (split payment).
    cashCents: int("cash_cents").notNull().default(0),
    status: mysqlEnum("status", ["pending", "paid", "failed"]).notNull().default("pending"),
    resultCode: varchar("result_code", { length: 16 }),
    resultDesc: varchar("result_desc", { length: 255 }),
    receiptNumber: varchar("receipt_number", { length: 32 }),
    // What was being sold, so the sale can be saved when the payment confirms.
    cartJson: text("cart_json").notNull(),
    sellerJson: text("seller_json").notNull(),
    saleId: int("sale_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (t) => [uniqueIndex("mpesa_checkout_uq").on(t.checkoutRequestId), index("mpesa_shop_idx").on(t.shopId)],
);

/**
 * Payments customers made straight to the shop's till or paybill (Safaricom C2B).
 * Safaricom sends each one to us; the cashier then links it to a sale.
 */
export const mpesaTillPayments = mysqlTable(
  "mpesa_till_payments",
  {
    id: int("id").autoincrement().primaryKey(),
    shopId: int("shop_id").notNull(),
    transId: varchar("trans_id", { length: 32 }).notNull(),
    amountCents: int("amount_cents").notNull(),
    payerName: varchar("payer_name", { length: 120 }),
    // Safaricom hides the full number; this is whatever they send.
    phone: varchar("phone", { length: 80 }),
    billRef: varchar("bill_ref", { length: 40 }),
    transTime: varchar("trans_time", { length: 20 }),
    saleId: int("sale_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("till_payments_trans_uq").on(t.transId), index("till_payments_shop_idx").on(t.shopId, t.createdAt)],
);

/** Products registered with KRA eTIMS, per shop (each shop is a KRA branch). */
export const etimsItems = mysqlTable(
  "etims_items",
  {
    shopId: int("shop_id").notNull(),
    productId: int("product_id").notNull(),
    itemCode: varchar("item_code", { length: 20 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.shopId, t.productId] })],
);
