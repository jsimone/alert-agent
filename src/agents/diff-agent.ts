import fs from "node:fs/promises";
import path from "node:path";
import type { DatasourceManifest, Logger, ResolvedConfig, RunManifest } from "../types.js";
import { analysisDir, analysisFile, pullDir, pullRunFile, pullsDir, rootRelative } from "../paths.js";
import { readJsonFile } from "../pull/state.js";
import { runAgent } from "./runner.js";
import { readAgentState, writeAgentState, type DiffAgentState } from "./watermark.js";

/**
 * Runs the diff-analysis agent over every pull newer than the watermark.
 * Pulls with zero delta records skip the agent but still advance the
 * watermark. The watermark only advances past a pull once its analysis file
 * exists, so failed runs are retried on the next invocation.
 */
export async function runDiffAgent(cfg: ResolvedConfig, logger: Logger): Promise<number> {
  const state = (await readAgentState<DiffAgentState>(cfg, "diff-agent")) ?? {};
  const pullIds = await listPullIds(cfg);
  const pending = pullIds.filter((id) => !state.lastAnalyzedPullId || id > state.lastAnalyzedPullId);

  if (pending.length === 0) {
    logger.info("no new pulls to analyze");
    return 0;
  }
  logger.info(`analyzing ${pending.length} pull(s): ${pending.join(", ")}`);

  for (const pullId of pending) {
    const run = await readJsonFile<RunManifest>(pullRunFile(cfg, pullId));
    if (!run) {
      logger.warn(`pull ${pullId} has no run.json (incomplete pull?); skipping past it`);
      await writeAgentState<DiffAgentState>(cfg, "diff-agent", { lastAnalyzedPullId: pullId });
      continue;
    }

    const manifests = await readManifests(cfg, pullId, run);
    const deltaCount = manifests.reduce(
      (sum, m) => sum + m.counts.new + m.counts.changed + m.counts.removed,
      0,
    );

    if (deltaCount === 0) {
      logger.info(`pull ${pullId}: no changes; skipping agent`);
      await writeAgentState<DiffAgentState>(cfg, "diff-agent", { lastAnalyzedPullId: pullId });
      continue;
    }

    const outFile = analysisFile(cfg, pullId);
    const taskPrompt = buildTaskPrompt(cfg, pullId, run, manifests, outFile);
    const outcome = await runAgent({ cfg, agentName: "diff-agent", taskPrompt, logger });

    // Guaranteed capture: if the agent replied with text but never wrote the
    // file, persist its reply as the analysis.
    if (!(await fileExists(outFile))) {
      if (!outcome.text?.trim()) {
        throw new Error(`diff-agent produced neither ${outFile} nor a text reply for pull ${pullId}`);
      }
      logger.warn(`diff-agent did not write ${outFile}; saving its reply text there`);
      await fs.mkdir(analysisDir(cfg, pullId), { recursive: true });
      await fs.writeFile(outFile, outcome.text.trim() + "\n", "utf8");
    }

    logger.info(`pull ${pullId}: analysis written to ${rootRelative(cfg, outFile)}`);
    await writeAgentState<DiffAgentState>(cfg, "diff-agent", { lastAnalyzedPullId: pullId });
  }

  return 0;
}

async function listPullIds(cfg: ResolvedConfig): Promise<string[]> {
  try {
    const entries = await fs.readdir(pullsDir(cfg), { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort(); // pullId format sorts chronologically
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function readManifests(
  cfg: ResolvedConfig,
  pullId: string,
  run: RunManifest,
): Promise<DatasourceManifest[]> {
  const manifests: DatasourceManifest[] = [];
  for (const connector of run.connectors) {
    const manifest = await readJsonFile<DatasourceManifest>(
      path.join(pullDir(cfg, pullId), connector.name, "manifest.json"),
    );
    if (manifest) manifests.push(manifest);
  }
  return manifests;
}

function buildTaskPrompt(
  cfg: ResolvedConfig,
  pullId: string,
  run: RunManifest,
  manifests: DatasourceManifest[],
  outFile: string,
): string {
  const lines: string[] = [
    `Analyze data pull ${pullId}.`,
    "",
    `Pull folder: ${rootRelative(cfg, pullDir(cfg, pullId))}`,
    `Write your analysis to exactly this file: ${rootRelative(cfg, outFile)}`,
    "",
    "## Connector status",
  ];
  for (const c of run.connectors) {
    lines.push(`- ${c.name}: ${c.status}${c.error ? ` (${c.error})` : ""}`);
  }

  lines.push("", "## Changes to analyze");
  for (const manifest of manifests) {
    const deltas = manifest.records;
    if (manifest.status === "error" || deltas.length === 0) continue;
    const dsDir = rootRelative(cfg, path.join(pullDir(cfg, pullId), manifest.datasource));
    lines.push(
      "",
      `### ${manifest.datasource} (${manifest.counts.new} new, ${manifest.counts.changed} changed, ${manifest.counts.removed} removed, ${manifest.counts.unchanged} unchanged)`,
      `Manifest: ${dsDir}/manifest.json`,
    );
    for (const record of deltas) {
      if (record.status === "new") {
        lines.push(`- NEW ${record.id}: ${dsDir}/${record.file}`);
      } else if (record.status === "changed") {
        lines.push(
          `- CHANGED ${record.id}: new version ${dsDir}/${record.file}, previous version ${record.previousFile ?? "(unknown)"}`,
        );
      } else {
        lines.push(`- REMOVED ${record.id}: last seen in ${record.previousFile ?? "(unknown)"}`);
      }
    }
  }

  return lines.join("\n");
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
