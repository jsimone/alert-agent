/**
 * Core contracts shared across the pull framework, connectors, agent
 * harnesses, and CLI.
 */

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** A single flattened item produced by a connector. */
export interface ConnectorRecord {
  /**
   * Stable identifier within the datasource (feed guid, issue number,
   * url slug, ...). The record's filename derives from it, so it must not
   * change between pulls for the same logical item.
   */
  id: string;
  title: string;
  /** Flattened markdown content. No frontmatter — the framework adds it. */
  body: string;
  sourceUrl?: string;
  /** ISO timestamp of original publication/update, when known. */
  publishedAt?: string;
}

/** Per-connector persistent cursor storage (etags, since-timestamps, ...). */
export interface ConnectorStateStore {
  get<T>(): Promise<T | undefined>;
  set<T>(value: T): Promise<void>;
}

export interface PullContext {
  now: Date;
  state: ConnectorStateStore;
  env: NodeJS.ProcessEnv;
  logger: Logger;
}

/**
 * Returned by fetch() when the upstream reported no change (HTTP 304 etc.).
 * Distinct from an empty array: it means "everything I knew is still
 * current", so the snapshot is left untouched.
 */
export const NOT_MODIFIED: unique symbol = Symbol("not-modified");

export type FetchResult = ConnectorRecord[] | typeof NOT_MODIFIED;

/**
 * A datasource connector. Implementations fetch the current set of known
 * records; the framework handles hashing, diffing against the previous pull,
 * and writing files.
 */
export interface Connector {
  /** Datasource id, used as folder name. Must match [a-z0-9-]+. */
  readonly name: string;
  /**
   * True when fetch() returns the complete known set every time (enables
   * removal detection). Windowed connectors (RSS, `since=` queries) leave
   * this false: absence from the window is not removal.
   */
  readonly reportsFullSet?: boolean;
  fetch(ctx: PullContext): Promise<FetchResult>;
}

// ---------------------------------------------------------------------------
// Source configuration (alert-agent.config.ts)
// ---------------------------------------------------------------------------

export interface RssSourceConfig {
  type: "rss";
  name: string;
  url: string;
  maxItems?: number;
}

export interface GithubSourceConfig {
  type: "github";
  name: string;
  /** "owner/repo" */
  repo: string;
  include?: Array<"releases" | "issues" | "pulls">;
  /** Env var holding the token. Defaults to GITHUB_TOKEN. */
  tokenEnv?: string;
}

export interface WebpageSourceConfig {
  type: "webpage";
  name: string;
  url: string;
  /** Optional CSS selector to scope the watched content. */
  selector?: string;
}

export type SourceConfig = RssSourceConfig | GithubSourceConfig | WebpageSourceConfig;

export interface AlertAgentConfig {
  /** Default "./data" */
  dataDir?: string;
  /** Default "./reports" */
  reportsDir?: string;
  model: {
    /** Model served through Cline's provider gateway. */
    modelId: string;
  };
  sources: SourceConfig[];
  email?: {
    subjectPrefix?: string;
  };
}

/** Config after validation and path resolution. */
export interface ResolvedConfig {
  rootDir: string;
  dataDir: string;
  reportsDir: string;
  modelId: string;
  sources: SourceConfig[];
  emailSubjectPrefix: string;
}

// ---------------------------------------------------------------------------
// Pull manifests
// ---------------------------------------------------------------------------

export type RecordStatus = "new" | "changed" | "removed";

export interface ManifestRecord {
  id: string;
  status: RecordStatus;
  /** Filename within the pull's datasource folder. Absent for "removed". */
  file?: string;
  /** Hash of the current body. Absent for "removed". */
  contentHash?: string;
  previousHash?: string;
  /** Repo-root-relative path of the file that held the previous version. */
  previousFile?: string;
}

export interface DatasourceManifest {
  datasource: string;
  pullId: string;
  createdAt: string;
  status: "ok" | "error";
  error: string | null;
  counts: { new: number; changed: number; removed: number; unchanged: number };
  records: ManifestRecord[];
}

export interface RunConnectorResult {
  name: string;
  status: "ok" | "error";
  error?: string;
  counts?: DatasourceManifest["counts"];
}

export interface RunManifest {
  pullId: string;
  startedAt: string;
  finishedAt: string;
  connectors: RunConnectorResult[];
}

/** Persistent per-datasource index of every known record. */
export interface SnapshotIndex {
  datasource: string;
  updatedAt: string;
  records: Record<
    string,
    {
      contentHash: string;
      /** Repo-root-relative path of the pull file that last wrote this record. */
      file: string;
      pullId: string;
    }
  >;
}
