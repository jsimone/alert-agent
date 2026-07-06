import type { AlertAgentConfig } from "./src/types.js";

/**
 * alert-agent configuration.
 *
 * - sources: the datasources polled on every `pull` run. `name` becomes the
 *   folder name for that datasource inside each pull (lowercase/digits/dashes).
 * - model: model used by the diff-analysis and summary agents, served through
 *   Cline's provider gateway (override per-machine with CLINE_MODEL_ID).
 */
const config: AlertAgentConfig = {
  dataDir: "./data",
  reportsDir: "./reports",
  model: {
    modelId: "anthropic/claude-sonnet-4-6",
  },
  sources: [
    {
      type: "rss",
      name: "hn-frontpage",
      url: "https://hnrss.org/frontpage?count=25",
      maxItems: 25,
    },
    {
      type: "github",
      name: "cline-repo",
      repo: "cline/cline",
      include: ["releases", "issues", "pulls"],
    },
    {
      type: "webpage",
      name: "example-watch",
      url: "https://example.com/",
    },
  ],
  email: {
    subjectPrefix: "[alert-agent]",
  },
};

export default config;
