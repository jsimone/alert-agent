import Parser from "rss-parser";
import TurndownService from "turndown";
import type { Connector, ConnectorRecord, FetchResult, PullContext, RssSourceConfig } from "../types.js";
import { NOT_MODIFIED } from "../types.js";

interface RssCursor {
  etag?: string;
  lastModified?: string;
}

/**
 * RSS/Atom connector. Uses conditional GET (ETag/Last-Modified) so an
 * unchanged feed costs one cheap 304; a 304 returns [] which the diff layer
 * treats as "no updates" (windowed source — no removal detection).
 */
export function createRssConnector(config: RssSourceConfig): Connector {
  const turndown = new TurndownService();

  return {
    name: config.name,
    reportsFullSet: false,

    async fetch(ctx: PullContext): Promise<FetchResult> {
      const cursor = (await ctx.state.get<RssCursor>()) ?? {};

      const headers: Record<string, string> = {
        "user-agent": "alert-agent/0.1 (+https://github.com/jsimone/alert-agent)",
      };
      if (cursor.etag) headers["if-none-match"] = cursor.etag;
      if (cursor.lastModified) headers["if-modified-since"] = cursor.lastModified;

      const response = await fetch(config.url, { headers, redirect: "follow" });
      if (response.status === 304) {
        ctx.logger.info("feed not modified (304)");
        return NOT_MODIFIED;
      }
      if (!response.ok) {
        throw new Error(`feed fetch failed: HTTP ${response.status} for ${config.url}`);
      }

      const xml = await response.text();
      const feed = await new Parser().parseString(xml);
      const items = feed.items.slice(0, config.maxItems ?? 50);

      const records: ConnectorRecord[] = [];
      for (const item of items) {
        const id = item.guid || item.link || item.title;
        if (!id) continue;

        const rawContent: string =
          (item as Record<string, string>)["content:encoded"] || item.content || item.summary || "";
        const bodyContent = /<[a-z][\s\S]*>/i.test(rawContent)
          ? turndown.turndown(rawContent)
          : rawContent;

        const parts = [`# ${item.title ?? "(untitled)"}`, ""];
        if (item.link) parts.push(`Link: ${item.link}`);
        if (item.creator || (item as Record<string, string>).author) {
          parts.push(`Author: ${item.creator ?? (item as Record<string, string>).author}`);
        }
        if (item.isoDate || item.pubDate) parts.push(`Published: ${item.isoDate ?? item.pubDate}`);
        if (bodyContent.trim()) parts.push("", bodyContent.trim());

        records.push({
          id,
          title: item.title ?? id,
          body: parts.join("\n"),
          sourceUrl: item.link,
          publishedAt: item.isoDate,
        });
      }

      await ctx.state.set<RssCursor>({
        etag: response.headers.get("etag") ?? undefined,
        lastModified: response.headers.get("last-modified") ?? undefined,
      });
      return records;
    },
  };
}
