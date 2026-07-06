import { agentStateFile } from "../paths.js";
import { readJsonFile, writeJsonFile } from "../pull/state.js";
import type { ResolvedConfig } from "../types.js";

export interface DiffAgentState {
  lastAnalyzedPullId?: string;
}

export interface SummaryAgentState {
  lastSummarizedPullId?: string;
  lastRunAt?: string;
}

export async function readAgentState<T>(cfg: ResolvedConfig, agentName: string): Promise<T | undefined> {
  return readJsonFile<T>(agentStateFile(cfg, agentName));
}

export async function writeAgentState<T>(cfg: ResolvedConfig, agentName: string, state: T): Promise<void> {
  await writeJsonFile(agentStateFile(cfg, agentName), state);
}
