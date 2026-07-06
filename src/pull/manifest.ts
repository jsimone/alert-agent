import fs from "node:fs/promises";
import path from "node:path";
import type {
  ConnectorRecord,
  DatasourceManifest,
  ManifestRecord,
  ResolvedConfig,
  SnapshotIndex,
} from "../types.js";
import { hashBody } from "../hash.js";
import { recordFilename, recordToMarkdown } from "../markdown.js";
import { datasourceDir, datasourceManifestFile, rootRelative, snapshotFile } from "../paths.js";
import { readJsonFile, writeJsonFile } from "./state.js";

/**
 * Diffs a connector's current record set against the persistent snapshot
 * index, writes ONLY new/changed records into the pull folder, writes the
 * datasource manifest, and updates the snapshot.
 *
 * `reportsFullSet`: connectors that return their complete known set (e.g. a
 * watched webpage) get removal detection; windowed connectors (RSS, GitHub
 * `since=` queries) must not, because absence from the window is not removal.
 */
export async function diffAndWrite(opts: {
  cfg: ResolvedConfig;
  pullId: string;
  datasource: string;
  records: ConnectorRecord[];
  reportsFullSet: boolean;
  now: Date;
}): Promise<DatasourceManifest> {
  const { cfg, pullId, datasource, records, reportsFullSet, now } = opts;

  const snapFile = snapshotFile(cfg, datasource);
  const snapshot: SnapshotIndex =
    (await readJsonFile<SnapshotIndex>(snapFile)) ?? {
      datasource,
      updatedAt: now.toISOString(),
      records: {},
    };

  const outDir = datasourceDir(cfg, pullId, datasource);
  const manifestRecords: ManifestRecord[] = [];
  const counts = { new: 0, changed: 0, removed: 0, unchanged: 0 };
  const seenIds = new Set<string>();
  const fetchedAt = now.toISOString();

  for (const record of records) {
    if (seenIds.has(record.id)) continue;
    seenIds.add(record.id);

    const contentHash = hashBody(record.body);
    const previous = snapshot.records[record.id];

    if (previous && previous.contentHash === contentHash) {
      counts.unchanged++;
      continue;
    }

    const filename = recordFilename(record.id);
    const filePath = path.join(outDir, filename);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(filePath, recordToMarkdown(record, { contentHash, fetchedAt }), "utf8");

    const entry: ManifestRecord = previous
      ? {
          id: record.id,
          status: "changed",
          file: filename,
          contentHash,
          previousHash: previous.contentHash,
          previousFile: previous.file,
        }
      : { id: record.id, status: "new", file: filename, contentHash };
    counts[entry.status === "new" ? "new" : "changed"]++;
    manifestRecords.push(entry);

    snapshot.records[record.id] = {
      contentHash,
      file: rootRelative(cfg, filePath),
      pullId,
    };
  }

  if (reportsFullSet) {
    for (const [id, previous] of Object.entries(snapshot.records)) {
      if (seenIds.has(id)) continue;
      counts.removed++;
      manifestRecords.push({
        id,
        status: "removed",
        previousHash: previous.contentHash,
        previousFile: previous.file,
      });
      delete snapshot.records[id];
    }
  }

  const manifest: DatasourceManifest = {
    datasource,
    pullId,
    createdAt: now.toISOString(),
    status: "ok",
    error: null,
    counts,
    records: manifestRecords,
  };

  await writeJsonFile(datasourceManifestFile(cfg, pullId, datasource), manifest);

  snapshot.updatedAt = now.toISOString();
  await writeJsonFile(snapFile, snapshot);

  return manifest;
}

/** Manifest for a NOT_MODIFIED result: nothing changed, snapshot untouched. */
export async function writeNotModifiedManifest(opts: {
  cfg: ResolvedConfig;
  pullId: string;
  datasource: string;
  now: Date;
}): Promise<DatasourceManifest> {
  const snapshot = await readJsonFile<SnapshotIndex>(snapshotFile(opts.cfg, opts.datasource));
  const manifest: DatasourceManifest = {
    datasource: opts.datasource,
    pullId: opts.pullId,
    createdAt: opts.now.toISOString(),
    status: "ok",
    error: null,
    counts: {
      new: 0,
      changed: 0,
      removed: 0,
      unchanged: Object.keys(snapshot?.records ?? {}).length,
    },
    records: [],
  };
  await writeJsonFile(datasourceManifestFile(opts.cfg, opts.pullId, opts.datasource), manifest);
  return manifest;
}

/** Manifest written when a connector fails; keeps the pull folder self-describing. */
export async function writeErrorManifest(opts: {
  cfg: ResolvedConfig;
  pullId: string;
  datasource: string;
  error: string;
  now: Date;
}): Promise<DatasourceManifest> {
  const manifest: DatasourceManifest = {
    datasource: opts.datasource,
    pullId: opts.pullId,
    createdAt: opts.now.toISOString(),
    status: "error",
    error: opts.error,
    counts: { new: 0, changed: 0, removed: 0, unchanged: 0 },
    records: [],
  };
  await writeJsonFile(datasourceManifestFile(opts.cfg, opts.pullId, opts.datasource), manifest);
  return manifest;
}
