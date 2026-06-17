# Architecture

## Overview

OnPath is a local-first CLI plus project-scoped daemon that wraps or adapts AI coding agents, records structured session events, runs stuck-loop detectors, and emits local warnings and reports. The CLI remains the user entry point; the daemon owns session execution when healthy, with an explicit inline fallback available through `onpath run --daemon off`.

```text
AI coding tool
  |
  | adapter, wrapper, hook, or plugin
  v
OnPath local daemon or inline runtime
  |
  v
SQLite event store
  |
  v
Detector engine
  |
  v
Warning, pause, block, recovery prompt, report
```

## Runtime Components

| Component | Responsibility | POC Priority |
| --- | --- | --- |
| CLI | User entry point and command routing | P0 |
| Local daemon | Own session state, file watching, detector loop, report generation, and project socket IPC | P0 |
| Event schema | Shared validation and typing | P0 |
| Event store | SQLite persistence and query helpers | P0 |
| Detector engine | Run basic detectors and emit findings | P0 |
| Semantic detector boundary | Build redacted semantic evidence requests and evaluate mockable inference results | Future/Paid boundary |
| Policy engine | Convert findings into local warn, pause, block, acknowledge, or bypass decisions | P2 local, future team distribution |
| Sync client | Build previewable redacted sync payloads and local queue entries after explicit opt-in | P2 local, future hosted dashboard |
| Analytics engine | Summarize local redacted sync queues with privacy thresholds | P2 local, future hosted analytics |
| Generic terminal wrapper | Execute agent command through PTY | P0 |
| File watcher | Observe file edits and hashes | P0 |
| Reporter | Write local Markdown reports | P0 |
| License client | Token checks for official distribution features | P1 |
| Detector pack verifier | Signed detector pack manifest verification | P1 |
| Native adapters | Tool-specific richer metadata | P2 |
| MCP server | Expose local read-only status, findings, reports, and prompts over stdio MCP | P2 |
| Pro loader | Load private detector engine or pack | Future |
| Hosted sync uploader | Upload selected redacted summaries only after opt-in | Future/Paid |
| Cloud client | Define typed endpoint contracts, disabled/offline behavior, and local mock transports | P2 boundary, future hosted service |
| IDE extension bridge | Read local findings and reports into editor workflows without execution control | P2 read-only boundary |

## Suggested Monorepo Shape

```text
onpath/
  apps/
    onpath-cli/
  packages/
    core/
    config/
    event-store/
    daemon/
    detectors/
    terminal-wrapper/
    file-watcher/
    reporter/
    license-client/
    detector-pack/
    pro-loader/
    mcp-server/
    adapters/
      claude-code/
      codex-cli/
      opencode/
      cursor-basic/
  docs/
  scripts/
```

The first implementation can start smaller:

```text
packages/core
packages/cli
packages/daemon
packages/detectors
packages/event-store
packages/terminal-wrapper
packages/file-watcher
packages/reporter
packages/adapters
packages/license-client
packages/detector-pack
packages/pro-loader
packages/policy-engine
packages/sync-client
packages/analytics
packages/mcp-server
packages/cloud-client
packages/ide-extension
```

Split packages only when the boundaries produce clearer tests or reusable APIs.

## Data Flow

1. User runs `onpath run -- <agent-command>`.
2. CLI resolves configuration and selects daemon mode: `auto`, `require`, or `off`.
3. When the daemon is healthy, CLI sends a local socket `run` request; otherwise `auto` falls back to the inline runtime and `require` fails clearly.
4. Daemon or inline runtime starts the child process through the terminal wrapper.
5. Runtime records session events, terminal output, command attempts, file changes, and timing into SQLite.
6. Detector engine consumes event windows.
7. Detector emits a finding when thresholds are crossed.
8. Policy engine converts findings into warn, pause, block, acknowledge, or bypass decisions.
9. CLI streams warning/output back to the user.
10. Reporter writes a session report at the end or on demand.

## Storage Model

SQLite should store:

- `sessions`: one row per monitored run.
- `events`: append-only event log.
- `findings`: detector findings with evidence.
- `reports`: generated report metadata.

Event payloads should be stored as validated JSON with indexed columns for session ID, event type, timestamps, severity, command hash, output signature, and file path hash.

## Boundaries

- Core packages must not perform network calls.
- Detector logic should be deterministic in the public POC.
- Semantic inference must stay outside `runDetectors` unless explicitly enabled through a later pro/private implementation.
- Policy evaluation must be local and deterministic in public source builds.
- Sync preview and queue behavior must be explicit, redacted, and local in public source builds.
- Cloud API clients must be mockable, disabled/offline by default, and independent from local monitoring.
- IDE extension surfaces must be read-only, offline-capable, and free of PTY, shell, upload, or policy mutation controls.
- License checks must not be required for local tests.
- Signed detector pack verification must fail closed without disabling public detectors.
- Missing pro engines must not disable public source-build behavior.
- MCP server should read from the same event store but should not own detector state.
- Native adapters should normalize into the same event schema as the generic wrapper.
- Local analytics surfaces must consume explicit redacted queue payloads and must not become required for local monitoring.
- Hosted cloud services must not be bundled in public release artifacts.
- Dashboard sync must never run by default and must reuse previewed payload objects when a hosted uploader is added.
- Team-managed policy distribution must be explicit and must not silently weaken local privacy.
- IDE and MCP surfaces must not expose PTY write or hidden shell execution.

## Failure Modes

| Failure | Expected Behavior |
| --- | --- |
| Daemon crashes | CLI should continue child process where possible and write a crash marker. |
| SQLite locked | Retry briefly, then degrade to buffered local event file. |
| File watcher unavailable | Continue terminal monitoring and mark file watcher disabled. |
| PTY unsupported | Fall back to direct child process with reduced fidelity. |
| License service unavailable | Continue source-build/dev mode; official binary behavior follows licensing spec. |
| MCP client disconnects | Continue monitoring session; MCP is not critical path. |

## Privacy Defaults

- Store local data under a user-controlled OnPath directory.
- Redact common secret patterns before writing terminal output snippets.
- Hash file paths or allow path redaction in reports.
- Do not upload events by default.
