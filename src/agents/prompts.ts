import fs from "node:fs/promises";
import path from "node:path";

export type AgentName = "diff-agent" | "summary-agent";

/**
 * Assembles an agent's system prompt from its committed prompt files:
 * prompts/<agent>/system.md (role + hard constraints) followed by
 * prompts/<agent>/rules.md (evolving judgment rules).
 */
export async function loadSystemPrompt(rootDir: string, agentName: AgentName): Promise<string> {
  const dir = path.join(rootDir, "prompts", agentName);
  const system = await fs.readFile(path.join(dir, "system.md"), "utf8");
  const rules = await fs.readFile(path.join(dir, "rules.md"), "utf8");
  return `${system.trim()}\n\n---\n\n# Current rules\n\n${rules.trim()}\n`;
}
