type P = {
  name?: string;
  barcode?: string | null;
  category?: string | null;
  unit?: string;
  price?: string;
  cost?: string;
  taxType?: string;
  kraItemClass?: string | null;
};

export function ProductFields({ p = {}, withStock = false }: { p?: P; withStock?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Name</label>
        <input className="input" id="name" name="name" defaultValue={p.name} required />
      </div>
      <div>
        <label className="label" htmlFor="barcode">Barcode</label>
        <input className="input" id="barcode" name="barcode" defaultValue={p.barcode ?? ""} placeholder="Scan or type" />
      </div>
      <div>
        <label className="label" htmlFor="category">Category</label>
        <input className="input" id="category" name="category" defaultValue={p.category ?? ""} placeholder="e.g. Drinks" />
      </div>
      <div>
        <label className="label" htmlFor="price">Selling price (KES)</label>
        <input className="input" id="price" name="price" inputMode="decimal" defaultValue={p.price} required />
      </div>
      <div>
        <label className="label" htmlFor="cost">Buying cost (KES)</label>
        <input className="input" id="cost" name="cost" inputMode="decimal" defaultValue={p.cost} />
      </div>
      <div>
        <label className="label" htmlFor="unit">Sold by</label>
        <select className="input" id="unit" name="unit" defaultValue={p.unit ?? "piece"}>
          <option value="piece">Piece</option>
          <option value="pack">Pack</option>
          <option value="kg">Kilogram</option>
          <option value="litre">Litre</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="taxType">Tax</label>
        <select className="input" id="taxType" name="taxType" defaultValue={p.taxType ?? "vat16"}>
          <option value="vat16">VAT 16%</option>
          <option value="zero">Zero-rated</option>
          <option value="exempt">Exempt</option>
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="kraItemClass">KRA item class code (for eTIMS, optional)</label>
        <input className="input" id="kraItemClass" name="kraItemClass" inputMode="numeric" maxLength={10} defaultValue={p.kraItemClass ?? ""} placeholder="Leave blank to use the shop's default" />
      </div>
      {withStock && (
        <>
          <div>
            <label className="label" htmlFor="openingStock">Stock in this shop now</label>
            <input className="input" id="openingStock" name="openingStock" inputMode="decimal" placeholder="0" />
          </div>
          <div>
            <label className="label" htmlFor="lowStockLevel">Warn me when stock is at or below</label>
            <input className="input" id="lowStockLevel" name="lowStockLevel" inputMode="decimal" placeholder="0" />
          </div>
        </>
      )}
    </div>
  );
}
