import fs from "node:fs";
import path from "node:path";
import type { Logger } from "./types.js";

const STALE_AFTER_MS = 30 * 60 * 1000;

interface LockInfo {
  pid: number;
  command: string;
  startedAt: string;
}

export interface Lock {
  release(): void;
}

/**
 * Single global lock shared by all mutating commands. Returns null when
 * another live run holds it (callers should exit 0 — cron-friendly). Stale
 * locks (dead pid or older than 30 minutes) are stolen with a warning.
 */
export function acquireLock(lockPath: string, command: string, logger: Logger): Lock | null {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const info: LockInfo = { pid: process.pid, command, startedAt: new Date().toISOString() };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      fs.writeSync(fd, JSON.stringify(info, null, 2));
      fs.closeSync(fd);
      return {
        release() {
          try {
            fs.unlinkSync(lockPath);
          } catch {
            // already gone
          }
        },
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const holder = readLockInfo(lockPath);
      if (holder && !isStale(holder)) {
        logger.info(
          `another run is in progress (pid ${holder.pid}, ${holder.command}, since ${holder.startedAt}); skipping`,
        );
        return null;
      }
      logger.warn(`stealing stale lock at ${lockPath} (holder: ${JSON.stringify(holder)})`);
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // raced with another steal; retry loop handles it
      }
    }
  }
  logger.warn("could not acquire lock after stale-steal retry; skipping");
  return null;
}

function readLockInfo(lockPath: string): LockInfo | null {
  try {
    return JSON.parse(fs.readFileSync(lockPath, "utf8")) as LockInfo;
  } catch {
    return null;
  }
}

function isStale(info: LockInfo): boolean {
  const age = Date.now() - Date.parse(info.startedAt);
  if (Number.isNaN(age) || age > STALE_AFTER_MS) return true;
  try {
    process.kill(info.pid, 0);
    return false;
  } catch {
    return true; // pid no longer running
  }
}
