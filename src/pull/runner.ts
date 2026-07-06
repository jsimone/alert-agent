import type {
  Connector,
  Logger,
  ResolvedConfig,
  RunConnectorResult,
  RunManifest,
} from "../types.js";
import { NOT_MODIFIED } from "../types.js";
import { childLogger } from "../logger.js";
import { connectorStateFile, makePullId, pullRunFile } from "../paths.js";
import { createConnectorStateStore, writeJsonFile } from "./state.js";
import { diffAndWrite, writeErrorManifest, writeNotModifiedManifest } from "./manifest.js";

const CONNECTOR_TIMEOUT_MS = 60_000;

export interface PullResult {
  pullId: string;
  run: RunManifest;
  /** True when at least one connector succeeded. */
  ok: boolean;
  /** Total new+changed+removed records across successful connectors. */
  deltaCount: number;
}

/**
 * Runs every connector, isolating failures: one connector erroring records an
 * error manifest and moves on. Connector cursors and snapshots are only
 * updated on that connector's success, so failed windows are retried on the
 * next run.
 */
export async function runPull(
  cfg: ResolvedConfig,
  connectors: Connector[],
  logger: Logger,
): Promise<PullResult> {
  const now = new Date();
  const pullId = makePullId(now);
  const startedAt = now.toISOString();
  logger.info(`pull ${pullId}: starting with ${connectors.length} connector(s)`);

  const results: RunConnectorResult[] = [];
  let deltaCount = 0;

  for (const connector of connectors) {
    const log = childLogger(logger, connector.name);
    try {
      const result = await withTimeout(
        connector.fetch({
          now,
          state: createConnectorStateStore(connectorStateFile(cfg, connector.name)),
          env: process.env,
          logger: log,
        }),
        CONNECTOR_TIMEOUT_MS,
        `connector "${connector.name}" timed out after ${CONNECTOR_TIMEOUT_MS / 1000}s`,
      );
      const manifest =
        result === NOT_MODIFIED
          ? await writeNotModifiedManifest({ cfg, pullId, datasource: connector.name, now })
          : await diffAndWrite({
              cfg,
              pullId,
              datasource: connector.name,
              records: result,
              reportsFullSet: connector.reportsFullSet ?? false,
              now,
            });
      const c = manifest.counts;
      deltaCount += c.new + c.changed + c.removed;
      log.info(`ok: ${c.new} new, ${c.changed} changed, ${c.removed} removed, ${c.unchanged} unchanged`);
      results.push({ name: connector.name, status: "ok", counts: c });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error(`failed: ${message}`);
      await writeErrorManifest({ cfg, pullId, datasource: connector.name, error: message, now });
      results.push({ name: connector.name, status: "error", error: message });
    }
  }

  const run: RunManifest = {
    pullId,
    startedAt,
    finishedAt: new Date().toISOString(),
    connectors: results,
  };
  await writeJsonFile(pullRunFile(cfg, pullId), run);

  const ok = results.some((r) => r.status === "ok");
  logger.info(
    `pull ${pullId}: done (${results.filter((r) => r.status === "ok").length}/${results.length} connectors ok, ${deltaCount} delta records)`,
  );
  return { pullId, run, ok, deltaCount };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
