# Phase 12: IDE Extensions

## Goal

Expose OnPath findings and reports in editor workflows while keeping the CLI the source of truth for monitoring behavior.

Status: complete for public read-only IDE extension boundary.

IDE extensions should help developers notice and act on findings without adding remote PTY control or hidden execution paths.

## Product Boundary

Public source may include:

- Local protocol definitions.
- Read-only extension examples.
- Smoke test fixtures.
- Editor UX guidelines.

Implemented in public source:

- `packages/ide-extension` defines a local read-only IDE snapshot protocol.
- `onpath ide snapshot --db <events.sqlite> --session <id>` emits offline JSON for editor integrations.
- IDE snapshots read local SQLite and report files without creating sessions, launching commands, writing PTY input, mutating policy, or uploading findings.
- Default snapshots hash local cwd, command, and report paths, and sanitize path-like fragments in finding summaries and recovery prompts.
- Capability manifests list allowed read capabilities and explicitly prohibit PTY write, shell execution, remote execution, default upload, and policy mutation.

Paid or private surfaces may include:

- Managed team policy views.
- Dashboard-connected extension features.
- Paid editor integrations.

## Scope

Completed:

- Decide initial IDE target order.
- Define local communication with OnPath.
- Show findings, evidence, reports, and recovery prompts.
- Respect local redaction settings.
- Add IDE smoke test fixtures.

Excluded:

- Direct remote PTY control.
- Editor-triggered shell execution without explicit local user action.
- Replacing CLI monitoring behavior.
- Uploading findings from the extension by default.

## Target Order

Initial target order should be:

1. VS Code-compatible extension using local filesystem or local MCP read APIs.
2. Cursor-compatible behavior where the VS Code extension model applies.
3. JetBrains or other editors after the local protocol is proven.

## Local Communication

Implemented local data sources:

- Generated Markdown reports.
- Local SQLite event store through a read-only helper.
- Local MCP read tools when implemented.

The extension must not write to PTY or launch agent commands in the initial version.

## Testing Plan

Completed:

- Local fixture tests for reading reports and findings.
- Redaction-respect tests.
- Smoke tests for activation and finding display.
- Negative tests proving no PTY write or remote execution surface exists.

## Acceptance

- IDE extension bridge reads local findings safely.
- No direct remote PTY control is introduced.
- Findings remain explainable through sanitized title, severity, summary, evidence IDs, report hashes, and recovery prompts.
- CLI remains the source of truth for monitoring behavior.
- Extension behavior works offline.

## Risks

- Editor convenience creating hidden execution surfaces.
- Extension displays leaking redacted paths or snippets.
- Divergence from CLI report semantics.

## Handoff

Phase 12 is complete for the public read-only IDE boundary. Future editor packages can build VS Code or Cursor UI on top of the snapshot protocol while preserving the prohibited capability manifest.
