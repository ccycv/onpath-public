# IDE Extensions Specification

## Scope

IDE extensions are Phase 12 surfaces for displaying local OnPath findings, reports, and recovery prompts.

The CLI remains the source of truth for monitoring behavior.

Public source implements a read-only bridge in `packages/ide-extension`; it is not a packaged VS Code marketplace extension.

## Initial Targets

1. VS Code-compatible extension.
2. Cursor-compatible behavior through the VS Code model when practical.
3. Other editors after the local protocol is stable.

## Local Data Sources

Implemented initial sources:

- Generated Markdown reports.
- Local SQLite event store through a read-only helper.
- Local MCP read tools when implemented.

The extension must respect local redaction settings.

`onpath ide snapshot --db <events.sqlite> --session <id>` emits the same local snapshot protocol that editor prototypes can consume. Snapshots are offline and set `remoteContacted: false`.

By default, snapshots hash local cwd, command, and report paths. Report text and local report paths are included only when explicitly requested. Finding summaries and recovery prompts sanitize path-like fragments and command references.

## Prohibited Capabilities

Initial IDE surfaces must not:

- Write to PTY.
- Execute shell commands remotely.
- Upload findings by default.
- Change team policy without explicit local user action.

The implemented capability manifest is read-only and explicitly prohibits:

- `pty-write`
- `shell-execution`
- `remote-execution`
- `default-upload`
- `policy-mutation`

## UI Requirements

The extension should show:

- Finding title and severity.
- Evidence summary.
- Recovery prompt.
- Link or path to the local report.
- Acknowledgement state when policy support exists.

The public bridge provides report path hashes by default. Raw local report paths are available only through explicit local opt-in for editor UIs that need clickable file links.

## Testing Requirements

- Fixture tests for reading reports.
- Redaction tests.
- Extension activation smoke tests.
- Negative tests for PTY and shell-control surfaces.
