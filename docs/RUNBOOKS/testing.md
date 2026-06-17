# Testing Runbook

## Test Strategy

Use Vitest for public POC tests.

## Test Layers

| Layer | Purpose |
| --- | --- |
| Unit | Zod schemas, normalization, detector thresholds, prompt text. |
| Integration | SQLite store, CLI command parsing, PTY wrapper, file watcher. |
| End-to-end | Full `onpath run -- <command>` POC scenario. |
| Golden fixtures | Stable reports and warning output. |

## Required POC Test

Scenario:

1. Start a fixture project with a deterministic failing test.
2. Run the same test command four times through a scripted stand-in agent.
3. Keep failure output unchanged.
4. Assert a repeated failure finding is emitted.
5. Assert warning text contains command, failure excerpt, attempts, elapsed time, and recovery prompt.
6. Assert Markdown report is written.

The Phase 3 fixture implements this scenario under `examples/stuck-loop-fixture`, and `pnpm run demo:phase3` performs the full smoke check.

## Detector Test Fixtures

Keep fixtures small and explicit:

- repeated command event sequence
- repeated failure event sequence
- changed output sequence that should not trigger
- repeated edit sequence
- time budget sequence

## Platform Tests

PTY behavior should be tested on:

- macOS
- Linux
- Windows postponed until broader public release prep

Native dependency installation should be tested on Node 24 LTS before the runtime recommendation is finalized.

## Documentation Tests

Run:

```bash
npm run docs:check
```

This catches broken local links and code/doc drift.

## Phase 3 Demo Check

Run:

```bash
pnpm run demo:phase3
```

The command verifies:

- direct fixture failure is deterministic
- four marked command starts and endings are captured
- the repeated command and repeated failure findings are persisted
- warning output contains the recovery prompt
- the Markdown report and transcript artifacts are written

## Phase 5 Release Check

Run:

```bash
pnpm run release:package
pnpm run release:verify
```

The release verifier checks:

- packaged `bin/onpath --help`
- release manifest token/cloud defaults
- release manifest package roots, entrypoints, Node engine, and native dependency expectations
- release archive checksum generation and verification
- LICENSE and README inclusion
- absence of private implementation paths
- absence of first-party package source directories, test build output, TypeScript build info, declaration maps, and package `tsconfig.json` files, including nested pnpm workspace dependency copies
- generated `artifacts/release/file-list.txt`
- packaged CLI stuck-loop smoke report
- extracted tarball `onpath-mcp` stdio smoke with an MCP client

## Local Acceptance Check

Run:

```bash
pnpm run acceptance:local
```

The local acceptance script builds the workspace, creates fresh validation workspaces under `artifacts/local-acceptance/`, and verifies:

- config, status, report, doctor, and daemon marker commands
- data list, strict-redacted export, deletion, and analytics deleted-session exclusion
- repeated command, repeated failure, time budget, repeated edit, and no-progress findings
- policy block behavior and persisted `policy.decision` events
- sync preview/enqueue redaction and local queue behavior
- privacy-thresholded local analytics
- read-only IDE snapshot output
- stdio MCP tool listing and local finding read behavior
- release package and extracted tarball verification

The primary artifact is `artifacts/local-acceptance/summary.json`.

## Phase 17 Durability Check

Run:

```bash
pnpm run durability:local
```

The durability script builds the workspace, creates fresh validation workspaces under `artifacts/durability/`, and verifies:

- long-running commands still close sessions and reports
- large terminal output keeps default reports metadata/hash based
- output signature failure excerpts stay capped at 500 characters
- rapid repeated file edits flush watcher events before session close
- interrupted child processes produce understandable failed session/report output
- explicit non-zero exits propagate and persist
- concurrent monitored sessions can write to one workspace database
- transient SQLite locks wait through the configured busy timeout
- direct process fallback works with `usePty=false`

The primary artifact is `artifacts/durability/summary-<platform>-<arch>.json`.

## Phase 17 Production and Security Checks

Run:

```bash
pnpm run production:verify
pnpm run security:verify
```

`production:verify` extracts the release archive into a clean temp workspace and validates packaged `bin/onpath` behavior for doctor, install/uninstall dry-runs, Cursor config round-trip, monitored run, status/report/data lifecycle, and strict-redacted support bundle output.

`security:verify` runs dependency audit, writes a dependency inventory, checks release checksum/provenance, validates MCP/IDE/cloud read-only and offline boundaries, and scans generated support/release evidence for private-looking paths or secrets.

## Phase 6 Planning Check

Phase 6 is a planning implementation. Its verification should prove that future streams are gated and the public baseline remains intact.

Required checks:

- every selected stream has a dedicated phase plan
- requirements traceability includes FR-016 through FR-021
- future specs exist for policy, sync/analytics, cloud API, and IDE extensions
- semantic detector boundaries are documented in the detector spec
- security and privacy review notes cover upload, inference, analytics, cloud, and IDE execution rules
- `pnpm run demo:phase3` still passes

Future Phase 7-12 checks should add stream-specific fixtures or mock-service tests before live integrations.

## Phase 7 Semantic Boundary Check

Phase 7 adds public semantic detector contracts and fixtures, not private inference code.

Required checks:

- semantic config validation defaults to disabled
- remote and hybrid inference require explicit opt-in
- fixture evaluation distinguishes stuck from legitimate exploration with mock clients
- redaction happens before mock remote inference receives evidence
- semantic unavailability does not break public deterministic detectors
- reports render semantic explanation and inference metadata
- `pnpm run demo:phase3` still passes

## Phase 8 Team Policy Check

Phase 8 adds local policy evaluation and policy audit events.

Required checks:

- policy schema validation rejects unknown or command-like fields
- precedence chooses CLI, project, user, team, then default
- more restrictive actions win within the same source
- bypass rules with `requireReason: true` require a reason
- `policy.decision` events validate and persist locally
- Markdown reports render policy decisions
- source builds do not require team policy services
- no policy action exposes remote PTY or shell control

## Phase 9 Dashboard Sync Check

Phase 9 adds public sync payload preview and local queue behavior, not a hosted dashboard uploader.

Required checks:

- payload schema validation covers finding, report, policy, and support bundle classes
- preview output uses the same payloads that enqueue stores
- raw command text, raw file paths, terminal excerpts, and un-hashed summaries are excluded
- normal `onpath run` sessions do not create sync events or queues
- local queues retain failed payloads and can be cleared
- retry and backoff behavior is tested with local mock clients
- `pnpm run demo:phase3` still passes

## CLI Readiness Check

Required checks:

- `onpath config init` writes `onpath.config.json` and refuses overwrite without `--force`.
- `onpath config print` merges local JSON config with built-in defaults.
- `onpath status` reports local event database session/finding counts without remote contact.
- `onpath report` prints the latest local session report and writes Markdown when `--output` is provided.
- `onpath daemon start` and `onpath daemon stop` manage only a transparent `.onpath/daemon-state.json` readiness marker in public source builds.
- `onpath doctor` checks Node.js, cwd, `.onpath` write access, SQLite initialization, PTY dependency availability, and local-first behavior.

## MCP Server Boundary Check

Required checks:

- MCP capability manifests are local-only, stdio-oriented, read-only, offline, and `remoteContacted: false`.
- Tool descriptors expose only read-only session, finding, report, and recovery-prompt operations.
- Resource descriptors expose recent sessions, session metadata, findings, and reports from local SQLite/report data.
- Prompt builders are deterministic and do not contact an LLM or remote service.
- Capability manifests prohibit PTY write, shell execution, remote execution, default upload, policy mutation, and finding acknowledgement.
- Mutating `onpath_acknowledge_finding` remains unimplemented until explicit mutation design and audit logging exist.
- The stdio entrypoint can be spawned by an MCP client and returns the read-only tool list over JSON-RPC.

Manual stdio smoke after building:

```bash
node packages/mcp-server/dist/stdio.js --workspace .
```

Use an MCP-compatible client for the smoke; the server communicates only over stdin/stdout and should not print non-protocol output to stdout.

## Detector Gap Check

Required checks:

- `--time-budget` produces a `time-budget-exceeded` finding after the configured elapsed budget.
- repeated `file.changed` events for the same file path hash produce a `repeated-file-edit` finding when no successful command intervenes.
- budget overrun plus repeated command or repeated edit evidence produces a `no-progress-session` finding.
- reports render file path hash and file change count metadata for repeated edit findings.
- sync summaries preserve repeated edit metadata without raw file paths.
- focused CLI tests exercise real local `onpath run --` sessions and file watcher output.

## Phase 10 Organization Analytics Check

Phase 10 adds local analytics over explicit sync queue payloads, not a hosted analytics service.

Required checks:

- aggregate summaries are built only from redacted Phase 9 queue payloads
- privacy thresholds suppress small-sample metrics
- retention filtering excludes old payloads
- selected session deletion excludes matching payloads
- output includes sessions monitored, findings by detector and severity, repeated command families, policy actions, and stuck-loop rate
- output excludes raw command text, raw terminal excerpts, and raw file paths
- `onpath analytics summarize --queue <path>` works in human and JSON modes
- `pnpm run demo:phase3` still passes

## Phase 11 Cloud API Check

Phase 11 adds public Cloud API client contracts and mocks, not a hosted service.

Required checks:

- disabled clients return explicit offline or missing-token status without remote contact
- cloud tokens are sent only to allow-listed HTTPS origins
- entitlement, detector-pack, pro-engine, sync, and support endpoints are tested with local mock transports
- entitlement errors, rate limits, and service unavailability are explicit
- upload endpoints accept only redacted Phase 9 sync summaries or explicit support bundles
- `onpath cloud status` does not print raw tokens or contact a service
- release verification rejects hosted cloud implementation paths
- `pnpm run demo:phase3` still passes

## Phase 12 IDE Extension Check

Phase 12 adds a public read-only IDE snapshot boundary, not a packaged marketplace extension.

Required checks:

- local SQLite session reads use a read-only connection and do not mutate the database
- snapshots remain offline and set `remoteContacted: false`
- default snapshots hash cwd, command, and report paths
- finding summaries and recovery prompts do not leak path-like command fragments
- report text and raw local report paths are included only with explicit flags
- capability manifests prohibit PTY write, shell execution, remote execution, default upload, and policy mutation
- `onpath ide snapshot` works as a source-of-truth CLI smoke command
- `pnpm run demo:phase3` still passes
