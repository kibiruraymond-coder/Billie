import * as XLSX from "xlsx";
import { describePayment } from "./billing";
import { STATUS_LABEL, type Customer } from "./admin";

/** YYYY-MM-DD in Nairobi time, or blank. */
function day(d: Date | null | undefined) {
  return d ? new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10) : null;
}

function book(name: string, header: string[], rows: (string | number | null)[][], widths: number[]): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
  sheet["!cols"] = widths.map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, name);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export const CUSTOMER_HEADER = [
  "Business", "Owner", "Phone", "Email", "Plan", "Status", "Paid until", "Shops",
  "Total paid (KES)", "Last payment", "Toward buying (KES)", "Sales last 30 days", "Last sale", "Joined", "Notes",
];

export function customersWorkbook(list: Customer[]): Buffer {
  const rows = list.map((c) => [
    c.businessName,
    c.name,
    c.phone,
    c.email,
    c.planName,
    STATUS_LABEL[c.status],
    c.status === "free" ? "Free" : day(c.access.dueAt),
    c.shopNames.join(", "),
    c.totalPaidCents / 100,
    day(c.lastPaidAt),
    c.buyCreditCents / 100,
    c.sales30,
    day(c.lastSaleAt),
    day(c.createdAt),
    c.adminNote,
  ]);
  return book("Customers", CUSTOMER_HEADER, rows, [28, 20, 14, 28, 22, 16, 12, 24, 14, 12, 14, 12, 12, 12, 40]);
}

export const PAYMENT_HEADER = ["Date", "Business", "For", "Amount (KES)", "How", "M-Pesa code", "Status", "Note"];

export function paymentsWorkbook(
  list: {
    businessName: string | null;
    kind: "months" | "buy" | "year";
    units: number;
    amountCents: number;
    method: "mpesa" | "manual";
    status: string;
    phone: string | null;
    mpesaCode: string | null;
    note: string | null;
    resultDesc: string | null;
    recordedBy: string | null;
    createdAt: Date;
    paidAt: Date | null;
  }[],
): Buffer {
  const rows = list.map((p) => [
    day(p.paidAt ?? p.createdAt),
    p.businessName,
    describePayment(p.kind, p.units),
    p.amountCents / 100,
    p.method === "mpesa" ? `M-Pesa prompt to ${p.phone ?? ""}` : `Recorded by ${p.recordedBy ?? ""}`,
    p.mpesaCode,
    p.status,
    p.note ?? (p.status === "failed" ? p.resultDesc : null),
  ]);
  return book("Payments", PAYMENT_HEADER, rows, [12, 28, 16, 14, 30, 14, 10, 40]);
}
