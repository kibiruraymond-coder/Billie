import {
  mysqlTable,
  int,
  varchar,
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
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("owners_email_uq").on(t.email)],
);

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
    active: boolean("active").notNull().default(true),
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
    note: varchar("note", { length: 255 }),
    byName: varchar("by_name", { length: 120 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("movements_shop_product_idx").on(t.shopId, t.productId)],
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
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("sales_shop_receipt_uq").on(t.shopId, t.receiptNo),
    index("sales_shop_created_idx").on(t.shopId, t.createdAt),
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
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("payments_sale_idx").on(t.saleId)],
);
