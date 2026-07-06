# alert-agent

Scheduled datasource polling with agent-based diff analysis and summarization, built on the [Cline SDK](https://docs.cline.bot/sdk/overview).

Two loops run on external cron:

1. **Short loop (~every 2h)** — `pull-and-analyze`: plain-code connectors download each datasource into a timestamped pull folder, storing only new/changed records plus a manifest describing the deltas. A Cline SDK agent then reads the deltas and writes a severity-tagged analysis.
2. **Long loop (~2×/day)** — `summarize`: a second Cline SDK agent reviews all analyses since its last run and decides whether anything merits a user-facing report. `send-reports` emails any new reports via SMTP.

```
connectors (plain code)          diff agent (Cline SDK)        summary agent (Cline SDK)
rss / github / webpage  ──────▶  data/analysis/<pull>/  ─────▶ reports/report-*.md ──▶ email
        │                                 ▲
        ▼                                 │
data/pulls/<pull>/<source>/*.md + manifest.json
```

## Setup

```bash
npm install
cp .env.example .env      # fill in CLINE_API_KEY (+ SMTP settings for email)
$EDITOR alert-agent.config.ts
```

Requires Node 22+. `CLINE_API_KEY` authenticates the agents against Cline's provider gateway; the model is set in `alert-agent.config.ts` (`model.modelId`, overridable per-machine with `CLINE_MODEL_ID`).

## Commands

| Command | What it does |
|---|---|
| `npm run pull` | Download all datasources into `data/pulls/<timestamp>/` (no agent) |
| `npm run analyze` | Diff agent analyzes every pull newer than its watermark |
| `npm run pull-and-analyze` | Both of the above — the short-loop cron job |
| `npm run summarize` | Summary agent reviews new analyses, maybe writes `reports/report-*.md` |
| `npm run send-reports` | Email unsent reports via SMTP, tracked in `reports/.sent.json` |
| `npm run check` | Typecheck |

All mutating commands share one lock (`data/locks/run.lock`); an overlapping cron run exits 0 with a log line instead of failing. Schedule with `crontab.example`.

## How data is stored

- `data/pulls/<pullId>/<source>/` — one markdown file per **new or changed** record (YAML frontmatter: id, title, source URL, content hash), plus `manifest.json` listing new/changed/removed/unchanged with pointers to each changed record's previous version. `run.json` records per-connector status; one connector failing never kills the run.
- `data/state/snapshot/<source>.json` — persistent index of every known record's content hash; this is what pulls are diffed against.
- `data/state/connectors/<source>.json` — connector cursors (HTTP validators, GitHub `since` watermarks) so polls are cheap.
- `data/analysis/<pullId>/analysis.md` — diff-agent output, every delta tagged `[noteworthy|routine|noise]`.
- `reports/` — summary reports awaiting `send-reports`.

Everything is plain markdown/JSON, deliberately agent-processable.

## Connectors

Configured in `alert-agent.config.ts`:

- **rss** — RSS/Atom feed; conditional GET via ETag/Last-Modified.
- **github** — releases, issues, and PRs for a repo (issues/PRs incrementally via `since=`); set `GITHUB_TOKEN` for higher rate limits or private repos.
- **webpage** — watches one URL (optional CSS `selector`), diffs the markdown-converted content.

Adding a datasource = implementing the `Connector` interface in `src/types.ts` (a `name` and one `fetch()` returning stable-id records) and registering it in `src/connectors/index.ts`. The framework handles hashing, diffing, file layout, manifests, and error isolation.

## Evolving the agents

Each agent's behavior lives in committed prompt files, split so the invariants and the judgment can evolve separately:

- `prompts/<agent>/system.md` — role and hard constraints (rarely edited)
- `prompts/<agent>/rules.md` — judgment rules (edit freely: what counts as noteworthy, the bar for a report, tone)

Git history of `prompts/` is the evolution log. Agents run headless (`yolo: true`) with the repo root as their workspace; harnesses verify the expected output file exists after each run and fall back to capturing the agent's reply text, and watermarks (`data/state/<agent>.json`) only advance on success so failed runs are retried.

## Email

`send-reports` needs `SMTP_HOST`, `EMAIL_FROM`, `EMAIL_TO` (plus `SMTP_USER`/`SMTP_PASS` if your server requires auth). Each report is sent as plain text markdown; `reports/.sent.json` is updated after every individual send, so retries never double-send.
