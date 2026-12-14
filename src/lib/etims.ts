// KRA eTIMS, Online Sales Control Unit (OSCU) API v2.0.
// Pure helpers here (payload building) plus a small HTTP client.
// ETIMS_BASE_URL can point at a mock server in tests.

export type EtimsEnv = "sandbox" | "production";

export function etimsBaseUrl(env: EtimsEnv) {
  if (process.env.ETIMS_BASE_URL) return process.env.ETIMS_BASE_URL.replace(/\/$/, "");
  return env === "production"
    ? "https://etims-api.kra.go.ke/etims-api"
    : "https://etims-api-sbx.kra.go.ke/etims-api";
}

export function receiptQrUrl(env: EtimsEnv, tin: string, branchId: string, signature: string) {
  const host = env === "production" ? "https://etims.kra.go.ke" : "https://etims-sbx.kra.go.ke";
  return `${host}/common/link/etims/receipt/indexEtimsReceiptData?Data=${tin}${branchId}${signature}`;
}

// Billie tax type -> KRA tax type code. B is VAT 16%, C zero-rated, A exempt.
export const TAX_CODE = { vat16: "B", zero: "C", exempt: "A" } as const;
const TAX_RATE: Record<string, number> = { A: 0, B: 16, C: 0, D: 0, E: 8 };
export const QTY_UNIT = { piece: "U", pack: "U", kg: "KG", litre: "LTR" } as const;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Nairobi time parts: YYYYMMDD and YYYYMMDDHHmmss. */
export function etimsDates(d: Date) {
  const s = new Date(d.getTime() + 3 * 3600_000).toISOString().replace(/[-T:]/g, "").slice(0, 14);
  return { day: s.slice(0, 8), full: s };
}

export function itemCode(productId: number, unit: keyof typeof QTY_UNIT) {
  // KE + item type 2 (finished product) + packaging NT + quantity unit + 7-digit number
  return `KE2NT${QTY_UNIT[unit]}${String(productId).padStart(7, "0")}`;
}

export type EtimsLine = {
  itemCode: string;
  itemClass: string;
  name: string;
  barcode?: string | null;
  unit: keyof typeof QTY_UNIT;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  taxType: keyof typeof TAX_CODE;
};

export function buildSalePayload(opts: {
  tin: string;
  branchId: string;
  invoiceNo: number;
  originalInvoiceNo?: number; // for credit notes
  kind: "sale" | "credit";
  /** "mixed" = part cash, part M-Pesa (KRA has one payment type per invoice: 07 Other). */
  paymentMethod: "cash" | "mpesa" | "mixed";
  date: Date;
  sellerName: string;
  shopName: string;
  shopAddress?: string | null;
  footer?: string | null;
  lines: EtimsLine[];
}) {
  const taxbl: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  const tax: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };

  const itemList = opts.lines.map((l, i) => {
    const code = TAX_CODE[l.taxType];
    const total = r2(l.lineTotalCents / 100);
    // Prices include VAT, so the tax is the VAT fraction of the total.
    const taxAmt = r2((total * TAX_RATE[code]) / (100 + TAX_RATE[code]));
    taxbl[code] = r2(taxbl[code] + total);
    tax[code] = r2(tax[code] + taxAmt);
    return {
      itemSeq: i + 1,
      itemCd: l.itemCode,
      itemClsCd: l.itemClass,
      itemNm: l.name.slice(0, 200),
      bcd: l.barcode ?? null,
      pkgUnitCd: "NT",
      pkg: l.quantity,
      qtyUnitCd: QTY_UNIT[l.unit],
      qty: l.quantity,
      prc: r2(l.unitPriceCents / 100),
      splyAmt: total,
      dcRt: 0,
      dcAmt: 0,
      isrccCd: null,
      isrccNm: null,
      isrcRt: null,
      isrcAmt: null,
      taxTyCd: code,
      taxblAmt: total,
      taxAmt,
      totAmt: total,
    };
  });

  const { day, full } = etimsDates(opts.date);
  const totTaxbl = r2(Object.values(taxbl).reduce((a, b) => a + b, 0));
  const totTax = r2(Object.values(tax).reduce((a, b) => a + b, 0));
  return {
    tin: opts.tin,
    bhfId: opts.branchId,
    trdInvcNo: String(opts.invoiceNo),
    invcNo: opts.invoiceNo,
    orgInvcNo: opts.originalInvoiceNo ?? 0,
    custTin: null,
    custNm: null,
    salesTyCd: "N",
    rcptTyCd: opts.kind === "credit" ? "R" : "S",
    pmtTyCd: { cash: "01", mpesa: "06", mixed: "07" }[opts.paymentMethod],
    salesSttsCd: "02",
    cfmDt: full,
    salesDt: day,
    stockRlsDt: full,
    cnclReqDt: null,
    cnclDt: null,
    rfdDt: opts.kind === "credit" ? full : null,
    rfdRsnCd: opts.kind === "credit" ? "06" : null,
    totItemCnt: itemList.length,
    taxblAmtA: taxbl.A, taxblAmtB: taxbl.B, taxblAmtC: taxbl.C, taxblAmtD: taxbl.D, taxblAmtE: taxbl.E,
    taxRtA: TAX_RATE.A, taxRtB: TAX_RATE.B, taxRtC: TAX_RATE.C, taxRtD: TAX_RATE.D, taxRtE: TAX_RATE.E,
    taxAmtA: tax.A, taxAmtB: tax.B, taxAmtC: tax.C, taxAmtD: tax.D, taxAmtE: tax.E,
    totTaxblAmt: totTaxbl,
    totTaxAmt: totTax,
    totAmt: totTaxbl,
    prchrAcptcYn: "N",
    remark: null,
    regrId: "billie",
    regrNm: opts.sellerName.slice(0, 60),
    modrId: "billie",
    modrNm: opts.sellerName.slice(0, 60),
    receipt: {
      custTin: null,
      custMblNo: null,
      rptNo: null,
      rcptPbctDt: full,
      trdeNm: opts.shopName.slice(0, 20),
      adrs: opts.shopAddress ?? null,
      topMsg: opts.shopName,
      btmMsg: opts.footer ?? "Thank you",
      prchrAcptcYn: "N",
    },
    itemList,
  };
}

export function buildItemPayload(tin: string, branchId: string, l: EtimsLine) {
  return {
    tin,
    bhfId: branchId,
    itemCd: l.itemCode,
    itemClsCd: l.itemClass,
    itemTyCd: "2",
    itemNm: l.name.slice(0, 200),
    itemStdNm: null,
    orgnNatCd: "KE",
    pkgUnitCd: "NT",
    qtyUnitCd: QTY_UNIT[l.unit],
    taxTyCd: TAX_CODE[l.taxType],
    btchNo: null,
    bcd: l.barcode ?? null,
    dftPrc: r2(l.unitPriceCents / 100),
    grpPrcL1: null, grpPrcL2: null, grpPrcL3: null, grpPrcL4: null, grpPrcL5: null,
    addInfo: null,
    sftyQty: null,
    isrcAplcbYn: "N",
    useYn: "Y",
    regrId: "billie",
    regrNm: "Billie",
    modrId: "billie",
    modrNm: "Billie",
  };
}

export class EtimsError extends Error {}

export type EtimsCreds = { env: EtimsEnv; tin: string; branchId: string; cmcKey?: string };

export async function etimsCall<T = Record<string, unknown>>(creds: EtimsCreds, path: string, body: object) {
  const res = await fetch(`${etimsBaseUrl(creds.env)}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      tin: creds.tin,
      bhfId: creds.branchId,
      ...(creds.cmcKey ? { cmcKey: creds.cmcKey } : {}),
    },
    body: JSON.stringify({ ...body, ...(creds.cmcKey ? { cmcKey: creds.cmcKey } : {}) }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => null)) as { resultCd?: string; resultMsg?: string; data?: T } | null;
  if (!res.ok || !json) throw new EtimsError(`KRA eTIMS did not respond properly (${res.status})`);
  if (json.resultCd !== "000" && json.resultCd !== "001") throw new EtimsError(`KRA eTIMS: ${json.resultMsg ?? "error"} (${json.resultCd})`);
  return json.data as T;
}
