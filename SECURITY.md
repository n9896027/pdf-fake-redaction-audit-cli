# Security and privacy

This source snapshot is intended for offline review of documents you own or are authorized to inspect. Only the current source is in scope for local maintenance. There is no hosted service, support SLA or signed distribution.

## Trust boundaries

- Run only a reviewed checkout, including its corpus and scripts. The benchmark trusts the local output directory and replaces its generated files. Run with ordinary user permissions, away from sensitive directories and mutable shared paths.
- Files can be malformed, costly to decode or structurally ambiguous. The CLI has size and parser limits. For material from unknown senders, use an isolated environment with CPU and memory limits. A successful inspection cannot rule out all privacy risks.
- The scanner reads file bytes locally, reports structural indicators and does not evaluate document actions. It has no account, telemetry, subprocess or network requirement. Optional validation scripts invoke external readers and a disposable local browser only on the bundled examples.
- Treat paths and results as sensitive. Do not record client names in public logs. Stop sharing a file if you suspect disclosure, preserve the original privately and follow the document owner's incident process.

## Reporting

Report concerns privately to the maintainer who supplied your copy. If a hosting service offers a private security advisory channel for your copy, use it. No public reporting endpoint is configured in this snapshot. Share the affected version, Node version, observed exit status and a fictional reproducer only. Do not send secrets, originals or screenshots of confidential material.
