import { describe, expect, it } from "vitest";
import { darajaPassword, darajaTimestamp, parseCallback, resultMessage } from "@/lib/mpesa";
import { normaliseKenyanPhone } from "@/lib/phone";

describe("phone numbers", () => {
  it("accepts the usual ways of writing a Safaricom number", () => {
    expect(normaliseKenyanPhone("0712 345 678")).toBe("254712345678");
    expect(normaliseKenyanPhone("+254 712-345-678")).toBe("254712345678");
    expect(normaliseKenyanPhone("712345678")).toBe("254712345678");
    expect(normaliseKenyanPhone("0110345678")).toBe("254110345678");
    expect(normaliseKenyanPhone("12345")).toBeNull();
  });
});

describe("daraja", () => {
  it("uses Nairobi time for the timestamp", () => {
    expect(darajaTimestamp(new Date("2026-12-09T07:05:09Z"))).toBe("20261209100509");
  });
  it("builds the password from shortcode, passkey and timestamp", () => {
    expect(darajaPassword("174379", "key", "20261209100509")).toBe(Buffer.from("174379key20261209100509").toString("base64"));
  });
  it("reads a successful callback", () => {
    const r = parseCallback({
      Body: {
        stkCallback: {
          MerchantRequestID: "m1",
          CheckoutRequestID: "ws_CO_1",
          ResultCode: 0,
          ResultDesc: "The service request is processed successfully.",
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 430 },
              { Name: "MpesaReceiptNumber", Value: "TLK2AB3CDE" },
              { Name: "PhoneNumber", Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(r).toMatchObject({ checkoutRequestId: "ws_CO_1", resultCode: 0, amount: 430, receiptNumber: "TLK2AB3CDE" });
  });
  it("explains a cancelled prompt in plain words", () => {
    expect(resultMessage(1032)).toMatch(/cancelled/);
  });
});
