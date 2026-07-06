import fs from "node:fs/promises";
import path from "node:path";
import type { ConnectorStateStore } from "../types.js";

export async function readJsonFile<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/** Atomic-ish JSON write (temp file + rename). */
export async function writeJsonFile(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  await fs.rename(tmp, file);
}

/** File-backed cursor store for one connector. */
export function createConnectorStateStore(file: string): ConnectorStateStore {
  return {
    async get<T>(): Promise<T | undefined> {
      return readJsonFile<T>(file);
    },
    async set<T>(value: T): Promise<void> {
      await writeJsonFile(file, value);
    },
  };
}
