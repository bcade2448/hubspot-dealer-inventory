import { XMLParser } from "fast-xml-parser";

// This adapter lives in backend/ rather than sync/src/ because Node resolves node_modules by
// walking up from the importing file: a package imported from /var/task/sync/… looks in
// /var/task/node_modules, which does not exist in the deployed bundle. Only backend/ has an
// installed node_modules, so anything needing an npm package has to live here.
import type { Vehicle } from "../../sync/src/vehicle.js";
import { detectMapping, mapRow, type Mapping } from "../../sync/src/adapters/field-map.js";

/**
 * XML feeds have no agreed shape: the vehicle list may be <vehicles><vehicle>…, <inventory>
 * <item>…, or an RSS-style <channel><item>…. Rather than hard-code element names, find the
 * deepest repeated element — the one appearing many times with the same tag is the record
 * list in every real-world layout.
 */
export function parseXmlFeed(raw: string): { vehicles: Vehicle[]; mapping: Mapping } {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
    // Values stay strings so one coercion path (field-map) handles every format.
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    cdataPropName: "__cdata",
  });

  let doc: any;
  try {
    doc = parser.parse(raw);
  } catch (e: any) {
    throw new Error(`XML feed could not be parsed: ${e?.message ?? e}`);
  }

  // A feed listing exactly one vehicle has no repeated element, so nothing parses as an
  // array. Fall back to the single record rather than telling a one-truck dealer their
  // feed is empty.
  const records = findRecordArray(doc) ?? findSingleRecord(doc);
  if (!records) throw new Error("XML feed contains no repeated vehicle elements — expected something like <vehicles><vehicle>…</vehicle></vehicles>");

  const flat = records.map(flattenRecord);
  const headers = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const mapping = detectMapping(headers, flat.slice(0, 20));
  return { vehicles: flat.map((r) => mapRow(r, mapping)), mapping };
}

/** Walk the tree and return the largest array of objects found. */
function findRecordArray(node: any, depth = 0): any[] | null {
  if (depth > 8 || node === null || typeof node !== "object") return null;
  let best: any[] | null = null;
  for (const value of Object.values(node)) {
    if (Array.isArray(value) && value.some((v) => v && typeof v === "object")) {
      const objs = value.filter((v) => v && typeof v === "object");
      if (!best || objs.length > best.length) best = objs;
    }
    const deeper = findRecordArray(value, depth + 1);
    if (deeper && (!best || deeper.length > best.length)) best = deeper;
  }
  return best;
}

/** Descend through single-child wrapper elements to the one record they contain. */
function findSingleRecord(node: any, depth = 0): any[] | null {
  if (depth > 8 || node === null || typeof node !== "object" || Array.isArray(node)) return null;
  const entries = Object.entries(node);
  const scalarCount = entries.filter(([, v]) => v === null || typeof v !== "object").length;
  // Three or more plain values is a record, not a wrapper.
  if (scalarCount >= 3) return [node];
  for (const [, v] of entries) {
    const found = findSingleRecord(v, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Flatten one record to string cells. Nested elements become dotted keys (`mileage.value`)
 * and repeated children become indexed keys (`image.0`), which is exactly the shape the
 * CSV feeds already use — so the same aliases and photo detection apply unchanged.
 */
function flattenRecord(rec: any): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (node: any, prefix: string, depth: number) => {
    if (depth > 6 || node === null || node === undefined) return;
    if (Array.isArray(node)) {
      // Repeated leaf elements (several <image>…</image>) belong under one key so they read
      // as a delimited cell; only repeated objects need index suffixes to stay distinct.
      const allLeaves = node.every((v) => v === null || typeof v !== "object");
      node.forEach((v, i) => walk(v, allLeaves ? prefix : prefix ? `${prefix}.${i}` : String(i), depth + 1));
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        // CDATA and text nodes belong to their parent key, not a child of it.
        const key = k === "__cdata" || k === "#text" ? prefix : prefix ? `${prefix}.${k}` : k;
        walk(v, key, depth + 1);
      }
      return;
    }
    const s = String(node).trim();
    if (s === "" || !prefix) return;
    // Repeated leaves under one key (several <image> elements) collapse to a delimited cell.
    out[prefix] = out[prefix] ? `${out[prefix]}|${s}` : s;
  };
  walk(rec, "", 0);
  return out;
}

export function xmlAdapter(raw: string): Vehicle[] {
  return parseXmlFeed(raw).vehicles;
}
