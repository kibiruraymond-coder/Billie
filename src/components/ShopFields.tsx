type S = { name?: string; location?: string | null; phone?: string | null; kraPin?: string | null; receiptFooter?: string | null; cashierCanVoid?: boolean };

export function ShopFields({ s = {} }: { s?: S }) {
  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="name">Shop name</label>
        <input className="input" id="name" name="name" defaultValue={s.name} required />
      </div>
      <div>
        <label className="label" htmlFor="location">Location</label>
        <input className="input" id="location" name="location" defaultValue={s.location ?? ""} placeholder="e.g. Kenyatta Avenue, Nakuru" />
      </div>
      <div>
        <label className="label" htmlFor="phone">Phone on receipts</label>
        <input className="input" id="phone" name="phone" defaultValue={s.phone ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="kraPin">KRA PIN</label>
        <input className="input uppercase" id="kraPin" name="kraPin" defaultValue={s.kraPin ?? ""} placeholder="A123456789B" />
      </div>
      <div>
        <label className="label" htmlFor="receiptFooter">Receipt message</label>
        <input className="input" id="receiptFooter" name="receiptFooter" defaultValue={s.receiptFooter ?? ""} placeholder="Thank you for shopping with us!" />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="cashierCanVoid" defaultChecked={s.cashierCanVoid ?? true} className="mt-1" />
        <span>
          <b>Cashiers can void sales</b>
          <span className="block text-slate-500">
            Cashiers can cancel their own sales from today&apos;s open till, with a reason. Every void shows on their end-of-day report.
            Switch off to need a manager&apos;s PIN for every void.
          </span>
        </span>
      </label>
    </div>
  );
}
