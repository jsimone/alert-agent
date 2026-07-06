import type { ConnectorRecord } from "./types.js";
import { createHash } from "node:crypto";

const MAX_SLUG_LENGTH = 80;

/**
 * Stable, collision-free filename for a record id. Slugs that lose
 * information to sanitization or truncation get an 8-char hash suffix so two
 * distinct ids can never map to the same file.
 */
export function recordFilename(id: string): string {
  const slug = id
    .toLowerCase()
    .replace(/https?:\/\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const lossy = slug.length === 0 || slug.length > MAX_SLUG_LENGTH || slug !== id;
  const base = slug.slice(0, MAX_SLUG_LENGTH) || "record";
  if (!lossy) return `${base}.md`;
  const suffix = createHash("sha256").update(id, "utf8").digest("hex").slice(0, 8);
  return `${base}-${suffix}.md`;
}

function yamlEscape(value: string): string {
  return JSON.stringify(value);
}

/** Serialize a record as markdown with YAML frontmatter. */
export function recordToMarkdown(
  record: ConnectorRecord,
  meta: { contentHash: string; fetchedAt: string },
): string {
  const lines = ["---"];
  lines.push(`id: ${yamlEscape(record.id)}`);
  lines.push(`title: ${yamlEscape(record.title)}`);
  if (record.sourceUrl) lines.push(`source_url: ${yamlEscape(record.sourceUrl)}`);
  if (record.publishedAt) lines.push(`published_at: ${yamlEscape(record.publishedAt)}`);
  lines.push(`fetched_at: ${yamlEscape(meta.fetchedAt)}`);
  lines.push(`content_hash: ${yamlEscape(meta.contentHash)}`);
  lines.push("---", "");
  lines.push(record.body.replaceAll("\r\n", "\n").trim());
  lines.push("");
  return lines.join("\n");
}
