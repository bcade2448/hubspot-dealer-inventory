export interface Vehicle {
  vin: string;
  stockNumber?: string;
  year: number;
  make: string;
  model: string;
  condition?: string;
  trim?: string;
  /** Manufacturer's list price, shown alongside the selling price when both are known. */
  msrp?: number;
  /** Price after rebates — the number a buyer actually pays when one applies. */
  rebatePrice?: number;
  bodyType?: string;
  price?: number;
  miles?: number;
  fuelType?: string;
  extColor?: string;
  photos: string[];
  status: "available" | "sold";
  locationId?: string;
  category: string;
  specs: Record<string, string | number>;
  description?: string;
}

export function slugify(v: Vehicle): string {
  return `${v.year} ${v.make} ${v.model} ${v.vin}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
