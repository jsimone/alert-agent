import { parse } from "node-html-parser";
import TurndownService from "turndown";
import type { Connector, FetchResult, PullContext, WebpageSourceConfig } from "../types.js";
import { NOT_MODIFIED } from "../types.js";

interface WebpageCursor {
  etag?: string;
  lastModified?: string;
}

/**
 * Web page watcher: fetches one URL, optionally scopes to a CSS selector,
 * converts to markdown, and emits exactly one record (id "page"). Returns the
 * full set every time, so the diff layer can detect content changes (and
 * removal never really applies to a single always-present record).
 */
export function createWebpageConnector(config: WebpageSourceConfig): Connector {
  const turndown = new TurndownService();

  return {
    name: config.name,
    reportsFullSet: true,

    async fetch(ctx: PullContext): Promise<FetchResult> {
      const cursor = (await ctx.state.get<WebpageCursor>()) ?? {};
      const headers: Record<string, string> = {
        "user-agent": "alert-agent/0.1 (+https://github.com/jsimone/alert-agent)",
      };
      if (cursor.etag) headers["if-none-match"] = cursor.etag;
      if (cursor.lastModified) headers["if-modified-since"] = cursor.lastModified;

      const response = await fetch(config.url, { headers, redirect: "follow" });
      if (response.status === 304) {
        ctx.logger.info("page not modified (304)");
        return NOT_MODIFIED;
      }
      if (!response.ok) {
        throw new Error(`page fetch failed: HTTP ${response.status} for ${config.url}`);
      }

      const html = await response.text();
      const root = parse(html);
      const scoped = config.selector ? root.querySelector(config.selector) : root;
      if (!scoped) {
        throw new Error(`selector "${config.selector}" matched nothing at ${config.url}`);
      }
      const title = root.querySelector("title")?.text.trim() || config.url;
      const markdown = turndown.turndown(scoped.toString());

      await ctx.state.set<WebpageCursor>({
        etag: response.headers.get("etag") ?? undefined,
        lastModified: response.headers.get("last-modified") ?? undefined,
      });

      return [
        {
          id: "page",
          title,
          body: [`# ${title}`, "", `URL: ${config.url}`, "", markdown.trim()].join("\n"),
          sourceUrl: config.url,
        },
      ];
    },
  };
}
