export type Http = typeof fetch;
const FILES = "https://api.hubapi.com/files/v3/files";

/** Uploads land in the dealer's own File Manager, under their own account and branding. */
export const FOLDER = "/dealer-inventory";

export interface UploadInput {
  name: string;
  type: string;
  bytes: Uint8Array;
}

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BYTES = 8 * 1024 * 1024;

/** Strip directory parts and anything that isn't a safe filename character. */
export function safeName(raw: string): string {
  const base = String(raw ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+/, "").slice(0, 100);
  return cleaned || "photo.jpg";
}

/**
 * Push one image into the dealer's HubSpot File Manager and return its public URL.
 * PUBLIC_INDEXABLE because these render on public vehicle pages — a private file would
 * 404 for every buyer.
 */
export async function uploadImage(token: string, file: UploadInput, http: Http = fetch): Promise<string> {
  if (!ALLOWED.has(file.type)) throw new Error(`Unsupported image type: ${file.type || "unknown"}. Use JPEG, PNG or WebP.`);
  if (file.bytes.byteLength === 0) throw new Error("That file is empty.");
  if (file.bytes.byteLength > MAX_BYTES) throw new Error("That image is too large. Please use one under 8 MB.");

  const form = new FormData();
  form.append("file", new Blob([file.bytes as any], { type: file.type }), safeName(file.name));
  form.append("folderPath", FOLDER);
  form.append("options", JSON.stringify({
    access: "PUBLIC_INDEXABLE",
    overwrite: false,
    // Keep both names unique so two dealers uploading "front.jpg" never collide.
    duplicateValidationStrategy: "NONE",
    duplicateValidationScope: "ENTIRE_PORTAL",
  }));

  const res = await http(FILES, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  if (!res.ok) throw new Error(`File upload failed: ${res.status} ${await res.text()}`);
  const body: any = await res.json();
  const url = body?.url ?? body?.friendlyUrl;
  if (!url) throw new Error("File upload returned no URL");
  return String(url);
}
