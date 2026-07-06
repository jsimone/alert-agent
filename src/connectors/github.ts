import type { Connector, ConnectorRecord, GithubSourceConfig, PullContext } from "../types.js";

interface GithubCursor {
  /** ISO watermark passed as `since=` to the issues endpoint. */
  issuesSince?: string;
  /** created_at of the newest release already seen. */
  lastReleaseAt?: string;
}

interface GithubRelease {
  tag_name: string;
  name: string | null;
  html_url: string;
  created_at: string;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
  body: string | null;
}

interface GithubIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  labels: Array<{ name?: string } | string>;
  user: { login: string } | null;
  body: string | null;
  pull_request?: unknown;
}

const PER_PAGE = 50;

/**
 * GitHub repo activity connector: releases, issues, and PRs. Issues and PRs
 * come from the same /issues endpoint (it includes PRs, distinguished by the
 * `pull_request` key) using `since=` incremental queries. Windowed source —
 * no removal detection.
 */
export function createGithubConnector(config: GithubSourceConfig): Connector {
  const include = new Set(config.include ?? ["releases", "issues", "pulls"]);

  return {
    name: config.name,
    reportsFullSet: false,

    async fetch(ctx: PullContext): Promise<ConnectorRecord[]> {
      const cursor = (await ctx.state.get<GithubCursor>()) ?? {};
      // Override for GitHub Enterprise or tests; public API by default.
      const API = ctx.env.GITHUB_API_URL ?? "https://api.github.com";
      const token = ctx.env[config.tokenEnv ?? "GITHUB_TOKEN"];
      const headers: Record<string, string> = {
        accept: "application/vnd.github+json",
        "user-agent": "alert-agent/0.1",
        "x-github-api-version": "2022-11-28",
      };
      if (token) headers.authorization = `Bearer ${token}`;

      const records: ConnectorRecord[] = [];
      const next: GithubCursor = { ...cursor };

      if (include.has("releases")) {
        const releases = await getJson<GithubRelease[]>(
          `${API}/repos/${config.repo}/releases?per_page=20`,
          headers,
        );
        for (const release of releases) {
          if (release.draft) continue;
          if (cursor.lastReleaseAt && release.created_at <= cursor.lastReleaseAt) continue;
          records.push(releaseToRecord(release));
          if (!next.lastReleaseAt || release.created_at > next.lastReleaseAt) {
            next.lastReleaseAt = release.created_at;
          }
        }
      }

      if (include.has("issues") || include.has("pulls")) {
        const sinceParam = cursor.issuesSince ? `&since=${encodeURIComponent(cursor.issuesSince)}` : "";
        const issues = await getJson<GithubIssue[]>(
          `${API}/repos/${config.repo}/issues?state=all&sort=updated&direction=desc&per_page=${PER_PAGE}${sinceParam}`,
          headers,
        );
        for (const issue of issues) {
          const isPull = issue.pull_request !== undefined;
          if (isPull && !include.has("pulls")) continue;
          if (!isPull && !include.has("issues")) continue;
          records.push(issueToRecord(issue, isPull));
          if (!next.issuesSince || issue.updated_at > next.issuesSince) {
            next.issuesSince = issue.updated_at;
          }
        }
      }

      await ctx.state.set<GithubCursor>(next);
      ctx.logger.info(`fetched ${records.length} record(s) from ${config.repo}`);
      return records;
    },
  };
}

async function getJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`GitHub API HTTP ${response.status} for ${url.replace(/\?.*$/, "")}`);
  }
  return (await response.json()) as T;
}

function releaseToRecord(release: GithubRelease): ConnectorRecord {
  const title = release.name || release.tag_name;
  const body = [
    `# Release: ${title}`,
    "",
    `Tag: ${release.tag_name}`,
    `Published: ${release.published_at ?? release.created_at}`,
    `Prerelease: ${release.prerelease}`,
    `Link: ${release.html_url}`,
    "",
    (release.body ?? "").trim(),
  ].join("\n");
  return {
    id: `release-${release.tag_name}`,
    title: `Release: ${title}`,
    body,
    sourceUrl: release.html_url,
    publishedAt: release.published_at ?? release.created_at,
  };
}

function issueToRecord(issue: GithubIssue, isPull: boolean): ConnectorRecord {
  const kind = isPull ? "pr" : "issue";
  const labels = issue.labels
    .map((l) => (typeof l === "string" ? l : l.name))
    .filter(Boolean)
    .join(", ");
  const body = [
    `# ${isPull ? "PR" : "Issue"} #${issue.number}: ${issue.title}`,
    "",
    `State: ${issue.state}${issue.closed_at ? ` (closed ${issue.closed_at})` : ""}`,
    `Author: ${issue.user?.login ?? "unknown"}`,
    labels ? `Labels: ${labels}` : "Labels: (none)",
    `Created: ${issue.created_at}`,
    `Updated: ${issue.updated_at}`,
    `Link: ${issue.html_url}`,
    "",
    (issue.body ?? "").trim(),
  ].join("\n");
  return {
    id: `${kind}-${issue.number}`,
    title: `${isPull ? "PR" : "Issue"} #${issue.number}: ${issue.title}`,
    body,
    sourceUrl: issue.html_url,
    publishedAt: issue.updated_at,
  };
}
