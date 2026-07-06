import fs from "node:fs";
import path from "node:path";
import type { Logger } from "./types.js";

/**
 * Timestamped logger that mirrors to stdout/stderr and (best-effort) to a
 * daily file under logs/.
 */
export function createLogger(logsDirPath: string, scope: string): Logger {
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(logsDirPath, `${day}.log`);
  fs.mkdirSync(logsDirPath, { recursive: true });

  function write(level: "INFO" | "WARN" | "ERROR", message: string): void {
    const line = `${new Date().toISOString()} [${level}] [${scope}] ${message}`;
    if (level === "ERROR") console.error(line);
    else console.log(line);
    try {
      fs.appendFileSync(file, line + "\n");
    } catch {
      // stdout already has the line; never fail a run over file logging
    }
  }

  return {
    info: (m) => write("INFO", m),
    warn: (m) => write("WARN", m),
    error: (m) => write("ERROR", m),
  };
}

export function childLogger(logger: Logger, scope: string): Logger {
  return {
    info: (m) => logger.info(`[${scope}] ${m}`),
    warn: (m) => logger.warn(`[${scope}] ${m}`),
    error: (m) => logger.error(`[${scope}] ${m}`),
  };
}
