import { createHash } from "node:crypto";

/**
 * Content hash of a record body. Line endings are normalized so platform or
 * transport differences don't register as changes.
 */
export function hashBody(body: string): string {
  const normalized = body.replaceAll("\r\n", "\n").trim();
  return "sha256:" + createHash("sha256").update(normalized, "utf8").digest("hex");
}
