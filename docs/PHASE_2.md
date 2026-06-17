# Phase 2: POC Core

## Goal

Implement the local POC core needed to prove a monitored agent session and repeated failure detection.

Status: complete for local POC core.

Phase 2 is complete when a developer can run:

```bash
onpath run -- <agent-command>
```

and OnPath can capture session events, terminal output, command attempts, file changes, detector findings, warnings, and a local Markdown report.

## Scope

Phase 2 includes:

- Zod-backed event schema and TypeScript types.
- Local SQLite event store.
- `onpath run -- <command>` CLI path.
- Generic terminal wrapper with PTY support where available.
- Session lifecycle handling.
- File watcher events.
- Repeated command detector.
- Repeated failure detector.
- Deterministic warning and recovery prompt output.
- Local Markdown report generation.
- Unit and integration tests for the POC core.

Phase 2 does not include:

- Full Phase 3 demonstration fixture project.
- Native Claude Code, Codex CLI, OpenCode, or Cursor adapters.
- MCP server implementation.
- License/token runtime enforcement.
- Cloud sync.
- Team policy engine.
- Semantic or LLM-based loop analysis.
- Dashboard or organization analytics.

## Requirements Covered

Phase 2 should satisfy these P0 requirements from the requirements document:

| Requirement | Phase 2 Coverage |
| --- | --- |
| FR-001 | `onpath run -- <command>` |
| FR-002 | Session lifecycle events |
| FR-003 | Command execution attempts and exit results |
| FR-004 | Terminal output snippets and normalized failure signatures |
| FR-005 | File change capture during monitored sessions |
| FR-006 | Local SQLite persistence |
| FR-007 | Repeated command detector |
| FR-008 | Repeated failure detector |
| FR-010 | Warning intervention in `warn` mode |
| FR-011 | Local Markdown session report |

Phase 2 should also preserve:

- NFR-001: local-first operation.
- NFR-002: privacy-preserving storage.
- NFR-003: deterministic public detectors.
- NFR-004: low overhead.
- NFR-006: explainable findings.
- NFR-007: recoverable reports after failures.
- NFR-008: drift protection.

## Package Ownership

Use the Phase 1 scaffold as the starting point:

```text
packages/core
packages/cli
packages/detectors
packages/event-store
packages/terminal-wrapper
packages/file-watcher
packages/reporter
```

Add new packages only when the boundary is clearer than expanding an existing package.

Recommended ownership:

| Area | Package |
| --- | --- |
| Event schemas, IDs, redaction helpers, hashing helpers | `packages/core` |
| CLI command parsing, run command, stderr/stdout output rules | `packages/cli` |
| SQLite schema, migrations, append/query helpers | `packages/event-store` |
| Detector contract, repeated command detector, repeated failure detector | `packages/detectors` |
| PTY/direct process execution, terminal output streaming, command attempt detection | `packages/terminal-wrapper` |
| File watcher | `packages/file-watcher` |
| Markdown reports | `packages/reporter` |

## Implementation Sequence

### 1. Event Schema

Tasks:

- Add Zod to the workspace.
- Define `OnPathEvent` envelope with `version: 1`.
- Define payload schemas for:
  - `session.started`
  - `session.ended`
  - `command.started`
  - `command.ended`
  - `terminal.output`
  - `file.changed`
  - `detector.finding`
  - `intervention.requested`
  - `report.generated`
- Add output normalization and failure signature helpers.
- Add redaction helpers for common tokens, API keys, and credentials.
- Add stable hash helpers for commands, output signatures, and file paths.

Acceptance:

- Zod validates all event types at runtime.
- TypeScript types are inferred from the schemas.
- Unit tests cover valid and invalid envelopes.
- Output normalization strips ANSI, normalizes whitespace, keeps relevant error lines, and hashes the normalized output.
- Redaction runs before terminal snippets are persisted.

### 2. SQLite Event Store

Tasks:

- Add `better-sqlite3`.
- Create tables:
  - `sessions`
  - `events`
  - `findings`
  - `reports`
- Enable WAL mode.
- Add migrations or idempotent schema initialization.
- Add append-only event insertion.
- Add indexed lookup helpers for session ID, event type, command hash, output signature, and file path hash.
- Add tests using temporary databases.

Acceptance:

- Events are validated before persistence.
- Session lifecycle rows and event rows stay consistent.
- Findings and reports can be queried by session.
- Tests prove persistence and retrieval across process-safe temporary DB files.

### 3. CLI Run Command

Tasks:

- Add a CLI framework, with Commander as the expected default.
- Implement `onpath run -- <command> [args...]`.
- Parse POC flags:
  - `--threshold <n>`
  - `--time-budget <duration>`
  - `--mode <warn|pause|block>`
  - `--report <path>`
  - `--cwd <path>`
  - `--agent <name>`
  - `--no-file-watch`
  - `--redact-paths`
  - `--json`
- Resolve a minimal config object from flags and defaults.
- Preserve child process exit codes unless OnPath itself fails before launch.

Acceptance:

- `onpath run -- pnpm test` launches the child command.
- Child stdout/stderr remains faithful to the terminal session.
- Human warnings go to stderr.
- JSON mode emits structured findings without ANSI decoration.
- Reports are written even when the child command fails.

### 4. Terminal Wrapper and Session Lifecycle

Tasks:

- Add `node-pty` for PTY execution.
- Add a direct child process fallback when PTY is unavailable.
- Emit session start and end events.
- Stream terminal output and emit redacted `terminal.output` events.
- Detect likely command attempts from terminal output and shell markers where possible.
- Preserve child exit code.
- Ensure PTY control is not exposed outside the local process.

Acceptance:

- PTY execution works on the local development platform.
- Fallback execution is tested independently.
- `session.ended` records exit code and elapsed time.
- Terminal output is visible to the user and persisted in redacted snippets.
- No remote API or MCP path can write to the PTY.

### 5. File Watcher

Tasks:

- Add `chokidar`.
- Watch the selected session cwd unless `--no-file-watch` is set.
- Ignore:
  - `.git`
  - `node_modules`
  - `dist`
  - `build`
  - `.turbo`
  - `coverage`
  - `.next`
  - `out`
- Emit `file.changed` events with path hash, change type, and content hash where available.
- Continue terminal monitoring if the watcher fails.

Acceptance:

- File changes during a session generate events.
- Ignored directories do not produce events.
- Watcher failure is recorded without aborting the child command.
- Path redaction settings are respected in reports.

### 6. Detector Engine

Tasks:

- Implement the detector input and finding contract.
- Implement repeated command detection with default threshold `4`.
- Implement repeated failure output detection with default threshold `4`.
- Persist `detector.finding` events and findings table rows.
- Generate deterministic recovery prompts.
- Print warning interventions in `warn` mode.

Acceptance:

- Unit tests cover repeated command detection.
- Unit tests cover repeated failure detection.
- Changed failure output does not trigger the strongest repeated failure warning.
- Findings include detector ID, severity, confidence, evidence event IDs, title, summary, and recovery prompt.
- Warning output includes repeated command, failure signature or excerpt, attempts, elapsed time, evidence IDs, and recovery prompt.

### 7. Markdown Reporter

Tasks:

- Generate a local Markdown report at session end.
- Include:
  - session metadata
  - timeline summary
  - command attempts
  - detector findings
  - evidence IDs
  - recovery prompts
  - report path
- Support `--report <path>`.
- Respect `--redact-paths`.
- Emit `report.generated`.

Acceptance:

- A report is written for successful and failed child commands.
- Report metadata is persisted in SQLite.
- Report content is stable enough for golden tests.
- Sensitive snippets and paths follow redaction settings.

### 8. Integration Path

Tasks:

- Wire CLI, wrapper, event store, detectors, and reporter into one monitored session flow.
- Add a scripted stand-in command for integration tests.
- Exercise four unchanged failing attempts without depending on a real coding agent.
- Keep the full fixture/demo polish for Phase 3.

Acceptance:

- Integration test records the expected event sequence.
- Four unchanged failing attempts produce a warning.
- The warning includes command, failure excerpt/signature, attempts, elapsed time, and recovery prompt.
- The Markdown report is created and references the finding.

## Testing Plan

Required tests:

- Unit tests for event schemas and invalid payloads.
- Unit tests for output normalization and redaction.
- Unit tests for command and output hashing.
- SQLite integration tests with temporary databases.
- CLI parsing tests for `run` flags and command passthrough.
- Terminal wrapper tests for PTY or fallback behavior.
- File watcher integration tests.
- Detector unit tests.
- Recovery prompt golden tests.
- Markdown report golden tests.
- End-to-end POC core test with a scripted stand-in agent.

Required verification commands:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm format:check
npm run docs:check
```

## Security and Privacy Checks

Before Phase 2 is considered complete:

- Confirm no cloud upload path exists.
- Confirm terminal snippets are redacted before persistence.
- Confirm local data location is user-controlled or clearly documented.
- Confirm PTY write control is only local and not exposed through HTTP or MCP.
- Confirm license/token checks do not block source-build tests.
- Confirm reports obey path redaction settings.

## Dependencies to Add

Expected runtime dependencies:

- `commander`
- `zod`
- `better-sqlite3`
- `node-pty` import path, currently backed by `@homebridge/node-pty-prebuilt-multiarch` for local prebuilt PTY support
- `chokidar`

Expected test/support dependencies may include:

- temporary directory helpers from Node.js standard library where sufficient
- small local fixtures under test directories

Do not add LLM SDKs or cloud clients in Phase 2.

## Phase 2 Exit Criteria

Phase 2 is done when:

- `onpath run -- <command>` works locally.
- Session lifecycle, terminal output, command attempts, file changes, findings, interventions, and reports are represented as validated events.
- Events, findings, sessions, and reports persist to local SQLite.
- Repeated command detection works at threshold `4`.
- Repeated failure detection works at threshold `4`.
- Warning output satisfies the POC warning contract.
- A Markdown report is produced at session end.
- The implementation runs offline after dependencies are installed.
- Required tests and repository checks pass.
- Drift baseline is refreshed only after mapped docs are reviewed.

## Handoff to Phase 3

Phase 3 should focus on demonstration quality:

1. Add a fixture project with a deterministic failing test.
2. Run a scripted stand-in agent or real agent through `onpath run --`.
3. Capture four unchanged failing attempts.
4. Produce the expected warning and recovery prompt.
5. Save a report artifact suitable for POC review.
