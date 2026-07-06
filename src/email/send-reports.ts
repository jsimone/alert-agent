import fs from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import type { Logger, ResolvedConfig } from "../types.js";
import { sentLogFile } from "../paths.js";
import { readJsonFile, writeJsonFile } from "../pull/state.js";

interface SentEntry {
  file: string;
  sentAt: string;
  messageId?: string;
}

/**
 * Scans reports/ for reports not yet recorded in .sent.json and emails each
 * one (oldest first). The sent-log is updated after every individual send, so
 * a mid-batch SMTP failure never re-sends delivered reports.
 */
export async function sendReports(cfg: ResolvedConfig, logger: Logger): Promise<number> {
  const unsent = await findUnsentReports(cfg);
  if (unsent.length === 0) {
    logger.info("no unsent reports");
    return 0;
  }

  const { transport, from, to } = createTransport();
  logger.info(`sending ${unsent.length} report(s) to ${to}`);

  let failures = 0;
  for (const file of unsent) {
    const fullPath = path.join(cfg.reportsDir, file);
    const body = await fs.readFile(fullPath, "utf8");
    const subject = `${cfg.emailSubjectPrefix} ${firstHeading(body) ?? file}`;
    try {
      const info = await transport.sendMail({ from, to, subject, text: body });
      await appendSentEntry(cfg, { file, sentAt: new Date().toISOString(), messageId: info.messageId });
      logger.info(`sent ${file} (${info.messageId})`);
    } catch (err) {
      failures++;
      logger.error(`failed to send ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return failures === 0 ? 0 : 1;
}

async function findUnsentReports(cfg: ResolvedConfig): Promise<string[]> {
  let files: string[];
  try {
    files = await fs.readdir(cfg.reportsDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const sent = new Set(
    ((await readJsonFile<SentEntry[]>(sentLogFile(cfg))) ?? []).map((e) => e.file),
  );
  return files
    .filter((f) => f.startsWith("report-") && f.endsWith(".md") && !sent.has(f))
    .sort();
}

async function appendSentEntry(cfg: ResolvedConfig, entry: SentEntry): Promise<void> {
  const log = (await readJsonFile<SentEntry[]>(sentLogFile(cfg))) ?? [];
  log.push(entry);
  await writeJsonFile(sentLogFile(cfg), log);
}

function createTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM, EMAIL_TO } = process.env;
  if (!SMTP_HOST || !EMAIL_FROM || !EMAIL_TO) {
    throw new Error(
      "Email is not configured: SMTP_HOST, EMAIL_FROM, and EMAIL_TO are required (see .env.example).",
    );
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT ?? 587),
    secure: SMTP_SECURE === "true",
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
  return { transport, from: EMAIL_FROM, to: EMAIL_TO };
}

function firstHeading(markdown: string): string | undefined {
  return markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
}
