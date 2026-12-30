import { slugify, type Vehicle } from "./vehicle.js";

export interface AlgoliaLike {
  replaceAllObjects(input: { indexName: string; objects: Record<string, any>[] }): Promise<unknown>;
}

export function toAlgoliaRecord(v: Vehicle): Record<string, any> {
  const specFacets: Record<string, string | number> = {};
  for (const [k, val] of Object.entries(v.specs)) specFacets[`spec_${k}`] = val;
  return {
    objectID: v.vin,
    vin: v.vin,
    stockNumber: v.stockNumber,
    year: v.year,
    make: v.make,
    model: v.model,
    condition: v.condition,
    bodyType: v.bodyType,
    price: v.price,
    trim: v.trim,
    msrp: v.msrp,
    rebatePrice: v.rebatePrice,
    miles: v.miles,
    fuelType: v.fuelType,
    extColor: v.extColor,
    photos: v.photos,
    locationId: v.locationId,
    category: v.category,
    description: v.description,
    slug: slugify(v),
    ...specFacets,
  };
}

export async function indexToAlgolia(
  index: AlgoliaLike, indexName: string, vehicles: Vehicle[],
): Promise<void> {
  const objects = vehicles.filter((v) => v.status === "available").map(toAlgoliaRecord);
  await index.replaceAllObjects({ indexName, objects });
}
