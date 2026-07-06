import { ClineCore } from "@cline/sdk";
import type { Logger, ResolvedConfig } from "../types.js";
import { loadSystemPrompt, type AgentName } from "./prompts.js";

export interface AgentRunOutcome {
  text: string | undefined;
  sessionId: string;
}

/**
 * The single touchpoint with the Cline SDK. Runs one headless agent session:
 * system prompt assembled from prompts/<agent>/{system,rules}.md, file/shell
 * tools enabled and auto-approved, cwd at the repo root so the agent can read
 * data/ and write analysis/report files directly.
 */
export async function runAgent(opts: {
  cfg: ResolvedConfig;
  agentName: AgentName;
  taskPrompt: string;
  logger: Logger;
}): Promise<AgentRunOutcome> {
  const { cfg, agentName, taskPrompt, logger } = opts;

  const apiKey = process.env.CLINE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "CLINE_API_KEY is not set. The diff-analysis and summary agents run through " +
        "Cline's provider gateway; add CLINE_API_KEY to .env (see .env.example).",
    );
  }

  const systemPrompt = await loadSystemPrompt(cfg.rootDir, agentName);
  logger.info(`starting ${agentName} session (model ${cfg.modelId})`);

  const cline = await ClineCore.create({ clientName: "alert-agent" });
  try {
    const result = await cline.start({
      config: {
        providerId: "cline",
        modelId: cfg.modelId,
        apiKey,
        cwd: cfg.rootDir,
        mode: "act",
        enableTools: true,
        enableSpawnAgent: false,
        enableAgentTeams: false,
        yolo: true, // headless: auto-approve tool use
        systemPrompt,
      },
      prompt: taskPrompt,
      interactive: false,
    });
    const text = result.result?.text;
    logger.info(
      `${agentName} session ${result.sessionId} finished` +
        (result.result ? ` (${result.result.iterations} iterations, finish: ${result.result.finishReason})` : ""),
    );
    return { text, sessionId: result.sessionId };
  } finally {
    await cline.dispose();
  }
}
