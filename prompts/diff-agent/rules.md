# Judgment rules (evolve these over time)

These rules refine how severities are assigned. When they conflict with the hard constraints in the system prompt, the system prompt wins.

## Always noteworthy
- New software releases, including prereleases of a major version.
- Security-related issues, PRs, or feed items (CVEs, vulnerability reports, urgent patches).
- A watched web page whose substantive content changed (pricing, terms, product availability, announcements).

## Usually routine
- New issues and PRs that are ordinary feature work or bug reports.
- Issue/PR state transitions (opened → closed, merged).
- New feed items that are on-topic but unremarkable.

## Noise
- Label, assignee, or milestone churn on issues/PRs with no text change.
- Web page diffs limited to dates, view counters, session tokens, or rotating ads.
- Duplicate or reposted feed items.
