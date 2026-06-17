# Production Support Runbook

## Scope

This runbook covers the public local CLI/MCP product. Hosted dashboard
deployment, marketplace IDE extensions, and paid/private detector internals
remain out of scope.

## Owners

Until a formal support rotation exists, the project maintainer owns release-blocking support triage and RC issue classification.

## First Response Target

For the first RC, use best-effort response targets:

- release blocker: same business day
- privacy/security concern: same business day
- install or startup failure: next business day
- detector/report usability issue: within three business days
- feature request: reviewed during release planning

These are expectations for the RC period, not a paid SLA.

## First Artifact To Request

Ask for a redacted support bundle before requesting raw local files:

```bash
bin/onpath support bundle --cwd . --redacted
```

The bundle excludes raw SQLite, raw terminal transcripts, raw command text, raw local paths, tokens, source snippets, and private repository URLs by default.

## Triage Categories

Use these categories in issues and release notes:

- `install`: archive extraction, native dependencies, PATH, Node version, AI-tool config
- `runtime`: `onpath run --`, PTY fallback, process exit behavior, file watcher behavior
- `database`: SQLite initialization, lock behavior, data lifecycle, corruption reports
- `detector`: repeated command, repeated failure, time budget, repeated edit, no-progress
- `policy`: local policy schema, precedence, warn/pause/block/bypass behavior
- `mcp`: stdio setup, project discovery, read-only tool/resource/prompt behavior
- `privacy`: redaction, support bundle, report/export/sync/IDE/MCP payload content
- `release`: package contents, checksum, manifest, provenance, rollback
- `docs`: installation, quickstart, troubleshooting, platform support

## Escalation Rules

Treat these as release blockers until investigated:

- support bundle privacy scan fails
- raw token, raw local path, raw command text, or source snippet appears in default support/report/sync/IDE/MCP output
- release artifact checksum mismatch
- packaged `bin/onpath` cannot run from an extracted archive
- MCP exposes shell execution, PTY write, upload, policy mutation, or acknowledgement capability
- hosted upload happens without explicit user action
- critical or high dependency vulnerability has no accepted-risk entry
- macOS or Linux production verifier fails for the advertised platform

## Unsupported Requests

Do not ask users for these before reviewing a redacted support bundle:

- `.onpath/events.sqlite`
- raw terminal transcripts
- full source tree archives
- raw AI-tool conversation logs
- private repository URLs
- license or cloud tokens

Raw artifacts can be requested only after a maintainer confirms the bundle is insufficient and explains the privacy tradeoff to the user.

## Closeout

Every resolved RC issue should record:

- platform and architecture
- OnPath version and artifact target
- command that failed
- whether remote services were contacted
- support bundle privacy status
- fix, workaround, or accepted risk
- whether release notes or docs need an update
