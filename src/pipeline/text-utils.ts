import crypto from "node:crypto";
import zlib from "node:zlib";

export function stripHtml(html: string): string {
  const decoded = html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");

  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|br|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function computeContentHash(title: string, bodyText: string): string {
  const normalized = `${title.trim().toLowerCase()}\n${bodyText
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()}`;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

export function compressText(text: string): Buffer {
  return zlib.gzipSync(Buffer.from(text, "utf8"));
}

export function decompressText(buf: Buffer): string {
  return zlib.gunzipSync(buf).toString("utf8");
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * Normalises canonical URLs by removing common tracking parameters (utm_*, ref, fbclid)
 * so cross-source references to the same artefact can be matched reliably.
 */
export function normalizeCanonicalUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const stripParams = [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "ref",
      "fbclid",
      "gclid",
      "mc_cid",
      "mc_eid",
    ];
    for (const p of stripParams) {
      parsed.searchParams.delete(p);
    }
    parsed.hash = "";
    const out = parsed.toString();
    return out.endsWith("/") && parsed.pathname !== "/" ? out.slice(0, -1) : out;
  } catch {
    return rawUrl.trim();
  }
}

/**
 * Enforces date integrity (no fabricated dates, no future dates).
 * Never substitutes the current timestamp when a source lacks a publication date.
 */
export function validatePublishedDate(
  raw: string | Date | number | null | undefined,
  now: Date = new Date()
): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;

  // Reject dates more than 24 hours in the future (allows minor timezone skew)
  const maxAllowed = now.getTime() + 24 * 60 * 60 * 1000;
  if (parsed.getTime() > maxAllowed) {
    throw new Error(
      `Rejected future publication date: ${parsed.toISOString()} (now: ${now.toISOString()})`
    );
  }

  // Reject implausible pre-web dates
  if (parsed.getUTCFullYear() < 1995) {
    return null;
  }
  return parsed;
}
