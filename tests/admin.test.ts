// Billie's own admin: customer status, search, renewals and money per month.
import { describe, expect, it } from "vitest";
import { readXlsx } from "@/lib/xlsx-reader";
import { access, type Account } from "@/lib/billing";
import {
  customerStatus, filterCustomers, inRange, intlPhone, nextRenewalCents, periodRange, reminderText,
  revenueByMonth, sortCustomers, toCustomer, whatsappLink,
} from "@/lib/admin";
import { customersWorkbook, CUSTOMER_HEADER } from "@/lib/admin-export";

const now = new Date("2026-12-17T09:00:00Z");
const acct = (over: Partial<Account> = {}): Account => ({
  plan: "monthly", paidUntil: new Date("2027-01-17T00:00:00Z"), createdAt: new Date("2026-11-01T00:00:00Z"),
  trialMonthsPaid: 0, buyCreditCents: 0, ...over,
});
let nextId = 1;
const cust = (over: Partial<Account> = {}, info: Partial<{ businessName: string; name: string; phone: string | null; email: string }> = {}, extra = {}) =>
  toCustomer(
    { ...acct(over), id: nextId++, businessName: "Mama Mboga", name: "Wanjiru", email: `x${nextId}@shop.ke`, phone: "0722 111222", adminNote: null, ...info },
    { shopNames: ["Main"], ...extra },
    now,
  );

describe("admin customer status", () => {
  it("names each state the way a seller thinks of it", () => {
    expect(cust().status).toBe("paid");
    expect(cust({ paidUntil: new Date("2026-12-20T00:00:00Z") }).status).toBe("due_soon");
    expect(cust({ paidUntil: new Date("2026-12-14T00:00:00Z") }).status).toBe("overdue");
    expect(cust({ paidUntil: new Date("2026-12-01T00:00:00Z") }).status).toBe("paused");
    expect(cust({ plan: "none", paidUntil: null, createdAt: new Date("2026-12-15T00:00:00Z") }).status).toBe("trying");
    expect(cust({ plan: "free" }).status).toBe("free");
    expect(cust({ paused: true }).status).toBe("paused_by_billie");
    expect(cust({ plan: "free", paused: true }).status).toBe("paused_by_billie");
  });

  it("a paused-by-Billie account can't sell even when paid up", () => {
    const a = access(acct({ paused: true }), now);
    expect(a).toMatchObject({ state: "locked", canUse: false, pausedByBillie: true });
    expect(customerStatus("monthly", access(acct(), now))).toBe("paid");
  });
});

describe("admin search and filters", () => {
  const list = [
    cust({}, { businessName: "Silver 3 Supermarket", name: "Kamau", phone: "0711 000111" }),
    cust({ plan: "owned" }, { businessName: "Duka la Juma", name: "Juma", phone: "+254 722 333444" }),
    cust({ paidUntil: new Date("2026-12-14T00:00:00Z") }, { businessName: "Corner Shop", name: "Achieng", phone: null }),
    cust({ paused: true }, { businessName: "Closed Ltd", name: "Otieno" }),
  ];
  it("finds by name, business, shop or phone in any format", () => {
    expect(filterCustomers(list, { q: "silver" }).map((c) => c.name)).toEqual(["Kamau"]);
    expect(filterCustomers(list, { q: "juma" }).map((c) => c.name)).toEqual(["Juma"]);
    expect(filterCustomers(list, { q: "0722333444" }).map((c) => c.name)).toEqual(["Juma"]);
    expect(filterCustomers(list, { q: "711 000" }).map((c) => c.name)).toEqual(["Kamau"]);
  });
  it("filters by plan and status", () => {
    expect(filterCustomers(list, { plan: "owned" }).map((c) => c.name)).toEqual(["Juma"]);
    expect(filterCustomers(list, { status: "overdue" }).map((c) => c.name)).toEqual(["Achieng"]);
    expect(filterCustomers(list, { status: "paused" }).map((c) => c.name)).toEqual(["Otieno"]);
    expect(filterCustomers(list, { status: "needs_attention" }).map((c) => c.name)).toEqual(["Achieng"]);
    expect(sortCustomers(list, "urgent")[0].name).toBe("Achieng");
    expect(sortCustomers(list, "name")[0].businessName).toBe("Closed Ltd");
  });
});

describe("admin renewals", () => {
  it("expects the right amount for each plan", () => {
    expect(nextRenewalCents({ plan: "monthly", trialMonthsPaid: 0 })).toBe(150_000);
    expect(nextRenewalCents({ plan: "try_to_buy", trialMonthsPaid: 1 })).toBe(100_000);
    expect(nextRenewalCents({ plan: "try_to_buy", trialMonthsPaid: 3 })).toBe(150_000);
    expect(nextRenewalCents({ plan: "owned", trialMonthsPaid: 0 })).toBe(400_000);
    expect(nextRenewalCents({ plan: "free", trialMonthsPaid: 0 })).toBeNull();
  });
  it("writes a WhatsApp reminder to a Kenyan number", () => {
    expect(intlPhone("0722 111222")).toBe("254722111222");
    expect(intlPhone("+254 722 111222")).toBe("254722111222");
    expect(intlPhone("12")).toBeNull();
    const c = cust({ paidUntil: new Date("2026-12-14T00:00:00Z") });
    const text = reminderText(c, (d) => d.toISOString().slice(0, 10), (n) => `KES ${n / 100}`);
    expect(text).toContain("KES 1500");
    expect(text).toContain("was due on 2026-12-14");
    expect(whatsappLink(c, text)).toMatch(/^https:\/\/wa\.me\/254722111222\?text=Hello/);
  });
});

describe("admin money", () => {
  it("adds up money per Nairobi month", () => {
    const months = revenueByMonth(
      [
        { amountCents: 3_000_000, paidAt: new Date("2026-12-17T06:00:00Z") },
        { amountCents: 150_000, paidAt: new Date("2026-11-30T22:00:00Z") }, // 1 Dec 01:00 in Nairobi
        { amountCents: 100_000, paidAt: new Date("2026-11-30T20:00:00Z") }, // 30 Nov 23:00 in Nairobi
      ],
      3,
      now,
    );
    expect(months.map((m) => m.cents)).toEqual([0, 100_000, 3_150_000]);
  });
  it("picks payments in a period", () => {
    const p = [
      { paidAt: new Date("2026-12-02T00:00:00Z"), createdAt: new Date("2026-12-02T00:00:00Z") },
      { paidAt: null, createdAt: new Date("2026-11-15T00:00:00Z") },
    ];
    expect(inRange(p, periodRange("this_month", now))).toHaveLength(1);
    expect(inRange(p, periodRange("last_month", now))).toHaveLength(1);
    expect(inRange(p, periodRange("all", now))).toHaveLength(2);
  });
  it("exports customers to Excel", async () => {
    const buf = customersWorkbook([cust({ plan: "owned" }, { businessName: "Duka" }, { totalPaidCents: 3_000_000 })]);
    const sheets = await readXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    expect(sheets.map((s) => s.name)).toEqual(["Customers"]);
    const rows = sheets[0].rows;
    expect(rows[0]).toEqual(CUSTOMER_HEADER);
    expect(rows[1]).toEqual(expect.arrayContaining(["Duka", "Bought", "Paid", 30000]));
  });
});
