import type { Connector, SourceConfig } from "../types.js";
import { createRssConnector } from "./rss.js";
import { createGithubConnector } from "./github.js";
import { createWebpageConnector } from "./webpage.js";

/** Instantiates the connector for a configured source. */
export function createConnector(source: SourceConfig): Connector {
  switch (source.type) {
    case "rss":
      return createRssConnector(source);
    case "github":
      return createGithubConnector(source);
    case "webpage":
      return createWebpageConnector(source);
  }
}

export function createConnectors(sources: SourceConfig[]): Connector[] {
  return sources.map(createConnector);
}
