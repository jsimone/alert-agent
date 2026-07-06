import path from "node:path";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import type { AlertAgentConfig, ResolvedConfig, SourceConfig } from "./types.js";

const NAME_PATTERN = /^[a-z0-9-]+$/;

export class ConfigError extends Error {}

/**
 * Loads and validates the config file: alert-agent.config.ts in the repo
 * root, or the file named by ALERT_AGENT_CONFIG (useful for test configs).
 */
export async function loadConfig(rootDir: string): Promise<ResolvedConfig> {
  const configPath = process.env.ALERT_AGENT_CONFIG
    ? path.resolve(rootDir, process.env.ALERT_AGENT_CONFIG)
    : path.join(rootDir, "alert-agent.config.ts");
  if (!fs.existsSync(configPath)) {
    throw new ConfigError(`Config file not found: ${configPath}`);
  }
  const mod = await import(pathToFileURL(configPath).href);
  const raw: AlertAgentConfig | undefined = mod.default;
  if (!raw || typeof raw !== "object") {
    throw new ConfigError(`${configPath} must default-export an AlertAgentConfig object`);
  }
  validate(raw);

  return {
    rootDir,
    dataDir: path.resolve(rootDir, raw.dataDir ?? "./data"),
    reportsDir: path.resolve(rootDir, raw.reportsDir ?? "./reports"),
    modelId: process.env.CLINE_MODEL_ID || raw.model.modelId,
    sources: raw.sources,
    emailSubjectPrefix: raw.email?.subjectPrefix ?? "[alert-agent]",
  };
}

function validate(raw: AlertAgentConfig): void {
  if (!raw.model?.modelId) throw new ConfigError("config: model.modelId is required");
  if (!Array.isArray(raw.sources) || raw.sources.length === 0) {
    throw new ConfigError("config: at least one source is required");
  }
  const seen = new Set<string>();
  for (const source of raw.sources) {
    validateSource(source);
    if (seen.has(source.name)) throw new ConfigError(`config: duplicate source name "${source.name}"`);
    seen.add(source.name);
  }
}

function validateSource(source: SourceConfig): void {
  if (!source.name || !NAME_PATTERN.test(source.name)) {
    throw new ConfigError(
      `config: source name "${source.name}" must match ${NAME_PATTERN} (used as a folder name)`,
    );
  }
  switch (source.type) {
    case "rss":
    case "webpage":
      if (!source.url) throw new ConfigError(`config: source "${source.name}" requires url`);
      break;
    case "github":
      if (!source.repo || !source.repo.includes("/")) {
        throw new ConfigError(`config: source "${source.name}" requires repo as "owner/name"`);
      }
      break;
    default:
      throw new ConfigError(`config: unknown source type ${JSON.stringify((source as { type?: string }).type)}`);
  }
}
