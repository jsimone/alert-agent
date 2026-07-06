import path from "node:path";
import type { ResolvedConfig } from "./types.js";

/** Colon-free UTC pull id, e.g. "2026-07-06T14-00-00Z". */
export function makePullId(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "-");
}

export function pullsDir(cfg: ResolvedConfig): string {
  return path.join(cfg.dataDir, "pulls");
}

export function pullDir(cfg: ResolvedConfig, pullId: string): string {
  return path.join(pullsDir(cfg), pullId);
}

export function pullRunFile(cfg: ResolvedConfig, pullId: string): string {
  return path.join(pullDir(cfg, pullId), "run.json");
}

export function datasourceDir(cfg: ResolvedConfig, pullId: string, datasource: string): string {
  return path.join(pullDir(cfg, pullId), datasource);
}

export function datasourceManifestFile(cfg: ResolvedConfig, pullId: string, datasource: string): string {
  return path.join(datasourceDir(cfg, pullId, datasource), "manifest.json");
}

export function connectorStateFile(cfg: ResolvedConfig, datasource: string): string {
  return path.join(cfg.dataDir, "state", "connectors", `${datasource}.json`);
}

export function snapshotFile(cfg: ResolvedConfig, datasource: string): string {
  return path.join(cfg.dataDir, "state", "snapshot", `${datasource}.json`);
}

export function agentStateFile(cfg: ResolvedConfig, agentName: string): string {
  return path.join(cfg.dataDir, "state", `${agentName}.json`);
}

export function analysisDir(cfg: ResolvedConfig, pullId: string): string {
  return path.join(cfg.dataDir, "analysis", pullId);
}

export function analysisFile(cfg: ResolvedConfig, pullId: string): string {
  return path.join(analysisDir(cfg, pullId), "analysis.md");
}

export function lockFile(cfg: ResolvedConfig): string {
  return path.join(cfg.dataDir, "locks", "run.lock");
}

export function sentLogFile(cfg: ResolvedConfig): string {
  return path.join(cfg.reportsDir, ".sent.json");
}

export function logsDir(cfg: ResolvedConfig): string {
  return path.join(cfg.rootDir, "logs");
}

/** Repo-root-relative form used inside manifests, so data dirs are relocatable. */
export function rootRelative(cfg: ResolvedConfig, absPath: string): string {
  return path.relative(cfg.rootDir, absPath);
}
