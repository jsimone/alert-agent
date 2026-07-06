import fs from "node:fs/promises";
import path from "node:path";
import type { Logger, ResolvedConfig } from "../types.js";
import { analysisFile, makePullId, pullDir, pullsDir, rootRelative } from "../paths.js";
import { runAgent } from "./runner.js";
import { readAgentState, writeAgentState, type SummaryAgentState } from "./watermark.js";

const NO_REPORT_TOKEN = "NO_REPORT";

/**
 * Runs the summary agent over everything new since its last successful run.
 * The agent decides whether the accumulated changes merit a user-facing
 * report; if not, it emits NO_REPORT and no file. The watermark advances only
 * on success, so a crashed run re-covers the same window next time.
 */
export async function runSummaryAgent(cfg: ResolvedConfig, logger: Logger): Promise<number> {
  const state = (await readAgentState<SummaryAgentState>(cfg, "summary-agent")) ?? {};
  const now = new Date();

  const pullIds = await listPullIds(cfg);
  const pending = pullIds.filter(
    (id) => !state.lastSummarizedPullId || id > state.lastSummarizedPullId,
  );
  if (pending.length === 0) {
    logger.info("no new pulls since last summary run");
    return 0;
  }

  const analyses: string[] = [];
  for (const pullId of pending) {
    if (await fileExists(analysisFile(cfg, pullId))) {
      analyses.push(pullId);
    }
  }
  if (analyses.length === 0) {
    logger.info(`no analysis files yet for ${pending.length} pending pull(s); leaving watermark for next run`);
    return 0;
  }

  const latestCovered = analyses[analyses.length - 1]!;
  const reportFile = path.join(cfg.reportsDir, `report-${makePullId(now)}.md`);
  const previousReport = await findLatestReport(cfg);

  const taskPrompt = buildTaskPrompt(cfg, analyses, previousReport, reportFile);
  const outcome = await runAgent({ cfg, agentName: "summary-agent", taskPrompt, logger });

  if (await fileExists(reportFile)) {
    logger.info(`report written: ${rootRelative(cfg, reportFile)}`);
  } else if (outcome.text?.includes(NO_REPORT_TOKEN)) {
    logger.info("summary agent decided nothing is report-worthy (NO_REPORT)");
  } else if (outcome.text?.trim()) {
    logger.warn(`summary agent did not write ${reportFile}; saving its reply text there`);
    await fs.mkdir(cfg.reportsDir, { recursive: true });
    await fs.writeFile(reportFile, outcome.text.trim() + "\n", "utf8");
  } else {
    throw new Error("summary agent produced neither a report file, NO_REPORT, nor reply text");
  }

  await writeAgentState<SummaryAgentState>(cfg, "summary-agent", {
    lastSummarizedPullId: latestCovered,
    lastRunAt: now.toISOString(),
  });
  return 0;
}

function buildTaskPrompt(
  cfg: ResolvedConfig,
  analysisPullIds: string[],
  previousReport: string | null,
  reportFile: string,
): string {
  const lines: string[] = [
    "Review all new information gathered since your last run and decide whether any of it merits a summary report for the user.",
    "",
    `If (and only if) there is report-worthy material, write the report to exactly this file: ${rootRelative(cfg, reportFile)}`,
    `If nothing meets the bar, do NOT create the file and end your reply with the single word ${NO_REPORT_TOKEN}.`,
    "",
    "## New material to review (oldest first)",
  ];
  for (const pullId of analysisPullIds) {
    lines.push(
      `- Pull ${pullId}: analysis ${rootRelative(cfg, analysisFile(cfg, pullId))}, raw data + manifests under ${rootRelative(cfg, pullDir(cfg, pullId))}/`,
    );
  }
  lines.push("", "## Previous report (for continuity — do not repeat what it already covered)");
  lines.push(previousReport ? `- ${rootRelative(cfg, previousReport)}` : "- (none yet — this would be the first report)");
  return lines.join("\n");
}

async function listPullIds(cfg: ResolvedConfig): Promise<string[]> {
  try {
    const entries = await fs.readdir(pullsDir(cfg), { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function findLatestReport(cfg: ResolvedConfig): Promise<string | null> {
  try {
    const files = (await fs.readdir(cfg.reportsDir))
      .filter((f) => f.startsWith("report-") && f.endsWith(".md"))
      .sort();
    const latest = files[files.length - 1];
    return latest ? path.join(cfg.reportsDir, latest) : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
