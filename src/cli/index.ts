import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { configureProxyFromEnv } from "../proxy.js";
import { loadConfig } from "../config.js";
import { createConnectors } from "../connectors/index.js";
import { createLogger } from "../logger.js";
import { acquireLock } from "../lock.js";
import { lockFile, logsDir } from "../paths.js";
import { runPull } from "../pull/runner.js";
import type { Logger, ResolvedConfig } from "../types.js";

const COMMANDS = ["pull", "analyze", "pull-and-analyze", "summarize", "send-reports"] as const;
type Command = (typeof COMMANDS)[number];

const rootDir = path.resolve(fileURLToPath(import.meta.url), "../../..");

async function main(): Promise<number> {
  configureProxyFromEnv();
  const command = process.argv[2] as Command | undefined;
  if (!command || !COMMANDS.includes(command)) {
    console.error(`Usage: alert-agent <${COMMANDS.join("|")}>`);
    return 2;
  }

  const cfg = await loadConfig(rootDir);
  const logger = createLogger(logsDir(cfg), command);

  const lock = acquireLock(lockFile(cfg), command, logger);
  if (!lock) return 0; // another run in progress — benign under cron

  try {
    switch (command) {
      case "pull":
        return await doPull(cfg, logger);
      case "analyze":
        return await doAnalyze(cfg, logger);
      case "pull-and-analyze": {
        const pullCode = await doPull(cfg, logger);
        if (pullCode !== 0) return pullCode;
        return await doAnalyze(cfg, logger);
      }
      case "summarize": {
        const { runSummaryAgent } = await import("../agents/summary-agent.js");
        return await runSummaryAgent(cfg, logger);
      }
      case "send-reports": {
        const { sendReports } = await import("../email/send-reports.js");
        return await sendReports(cfg, logger);
      }
    }
  } catch (err) {
    logger.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    return 1;
  } finally {
    lock.release();
  }
}

async function doPull(cfg: ResolvedConfig, logger: Logger): Promise<number> {
  const result = await runPull(cfg, createConnectors(cfg.sources), logger);
  return result.ok ? 0 : 1;
}

async function doAnalyze(cfg: ResolvedConfig, logger: Logger): Promise<number> {
  const { runDiffAgent } = await import("../agents/diff-agent.js");
  return await runDiffAgent(cfg, logger);
}

process.exitCode = await main();
