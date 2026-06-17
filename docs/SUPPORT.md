# Support Policy

## Public Source Builds

Public source builds are supported for local development, testing, and POC evaluation.

Expected support surface:

- install dependencies with pnpm
- run workspace checks
- run `onpath run -- <command>`
- run `pnpm run demo:phase3`
- inspect local Markdown reports
- create redacted support bundles

Source builds do not require a license token.

## Official Release Artifacts

Official release artifact production is handled outside this public source
repository. Public source builds should pass:

```bash
pnpm run ci
```

For support, ask users for a redacted support bundle before requesting any
other artifact:

```bash
bin/onpath support bundle --cwd . --redacted
```

The support bundle includes local doctor/status/session/report metadata, selected redacted report text, package version, runtime mode, MCP dry-run metadata, and local-only flags. It excludes raw SQLite databases, raw terminal transcripts, raw command text, raw local paths, tokens, source snippets, and private repository URLs by default.

Treat privacy leaks, packaged CLI startup failures, unsupported MCP
mutation/execution capabilities, and unexpected uploads as blockers until
investigated.

## Paid or Private Features

Paid support may cover:

- official binary usage
- signed detector pack updates
- pro engine access
- cloud API
- team dashboard
- private rules
- official support channels

The public source repo defines the interfaces for these boundaries, but it does not include private implementations.

Phase 6 follow-up plans define the order and acceptance criteria for these surfaces before implementation begins.

Phase 7 public source support covers semantic detector contracts, fixtures, redaction behavior, and mock-client tests. It does not include support for a private semantic inference engine.

Phase 8 public source support covers local policy schema validation, local policy evaluation, policy audit events, and report rendering. It does not include hosted team policy distribution.

Phase 9 public source support covers sync payload schemas, redacted preview output, local queue files, mock retry behavior, and local sync audit events. It does not include hosted dashboard operation or real uploads.

Phase 10 public source support covers local aggregate analytics over explicit redacted sync queues, privacy threshold suppression, retention filtering, deletion filtering, and `onpath analytics summarize`. It does not include hosted analytics dashboards or organization trend storage.

Phase 11 public source support covers Cloud API endpoint contracts, disabled/offline behavior, local mock transports, token redaction, upload payload validation, and `onpath cloud status`. It does not include a hosted API implementation.

Phase 12 public source support covers read-only IDE snapshot schemas, local report/session loading, offline activation behavior, path/command sanitization, prohibited capability manifests, and `onpath ide snapshot`. It does not include packaged marketplace extensions or editor-triggered execution controls.

Public source support also covers the `@onpath/mcp-server` read-only package boundary: local tool/resource/prompt descriptors, SQLite/report reads, deterministic recovery prompts, and prohibited mutation/execution capability manifests. It does not include remote HTTP MCP, shell/PTY control, or mutating acknowledge behavior.

## Unsupported in the Public POC

- cloud dashboard operation or hosted sync upload
- hosted Cloud API implementation
- hosted organization analytics
- billing portal
- private semantic detector implementation
- remote PTY control
- hidden session upload
- cloud API as a dependency for local monitoring
- editor-triggered shell execution
- IDE default upload or policy mutation
- remote HTTP MCP
- MCP PTY write, shell execution, or finding mutation
- support requests that require raw SQLite or raw terminal transcripts before a redacted support bundle has been reviewed
