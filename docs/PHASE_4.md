# Phase 4: Adapter Expansion

## Goal

Add richer metadata where tool-specific agent surfaces allow it, while preserving the generic wrapper and normalized event schema proven by Phase 3.

Status: complete for identified adapter expansion.

Phase 4 is complete when OnPath can identify the initial supported coding-agent targets, route them through adapter boundaries, and still reproduce the Phase 3 stuck-loop demo behavior through the same detector, event store, and report contracts.

## Scope

Phase 4 includes:

- Implementation-time research for current Claude Code, Codex CLI, OpenCode, and Cursor surfaces.
- Adapter detection for known command shapes.
- Adapter metadata labels for agent name, adapter name, session labels, and command source.
- A shared adapter contract that normalizes observations into `OnPathEvent`.
- CLI integration for automatic adapter detection and explicit `--agent <name>` hints.
- Tests that prove adapters do not change detector semantics.
- Documentation updates for supported adapter capability levels and known limits.

Phase 4 does not include:

- Cloud sync.
- License or entitlement enforcement.
- MCP server implementation.
- Semantic or LLM-based loop analysis.
- Team policy engine.
- Dashboard or organization analytics.
- Native UI pause/block flows unless an agent exposes a stable local hook during implementation research.

## Requirements Covered

Phase 4 should satisfy:

| Requirement | Phase 4 Coverage |
| --- | --- |
| FR-001 | Preserve `onpath run -- <agent-command>` |
| FR-002 | Preserve session lifecycle events with adapter labels |
| FR-003 | Preserve command attempt capture |
| FR-004 | Preserve terminal output and output signatures |
| FR-005 | Preserve file change capture |
| FR-006 | Preserve SQLite persistence |
| FR-010 | Preserve warning intervention behavior |
| FR-011 | Preserve Markdown reports |
| FR-015 | Add native adapter support for selected agents |

Phase 4 should also preserve:

- NFR-001: local-first operation.
- NFR-002: privacy-preserving storage.
- NFR-003: deterministic public detectors.
- NFR-004: low overhead.
- NFR-006: explainable findings.
- NFR-008: drift protection.

## Starting Point

Phase 3 provides:

- A deterministic stuck-loop fixture.
- A stable demo command: `pnpm run demo:phase3`.
- Generic terminal wrapping with PTY fallback.
- Shell marker command attempt capture.
- Local SQLite persistence.
- Deterministic repeated command and repeated failure detectors.
- Reviewable report and transcript artifacts.

Phase 4 should keep this path working as the baseline scenario for every adapter change.

## Adapter Capability Target

Phase 4 targets these capability levels from the adapter specification:

| Level | Phase 4 Target |
| --- | --- |
| `generic` | Already implemented by the terminal wrapper |
| `identified` | Primary Phase 4 target |
| `structured` | Research only unless a stable local surface is available |
| `interactive` | Research only unless a stable local surface is available |

The implementation should prefer dependable identified adapters over brittle structured parsing.

## Package Ownership

Implemented ownership:

```text
packages/adapters
packages/cli
packages/core
packages/terminal-wrapper
```

The first implementation uses a single `packages/adapters` package. Split per-agent packages only if dependency or test isolation becomes clearer.

Implemented adapter IDs:

| Adapter ID | Command Shapes | Capability |
| --- | --- | --- |
| `generic` | unknown commands | `generic` |
| `claude-code` | `claude` | `identified` |
| `codex-cli` | `codex` | `identified` |
| `opencode` | `opencode` | `identified` |
| `cursor-basic` | `cursor-agent`, `agent` | `identified` |

## Implementation Sequence

### 1. Research Current Agent Surfaces

Status: complete.

Tasks:

- Verify current command shapes for Claude Code, Codex CLI, OpenCode, and Cursor basic workflows at implementation time.
- Record observed binary names, version commands, flags, hooks, environment variables, output formats, and limitations.
- Identify whether each agent can safely expose session IDs, command/action events, or hook metadata.
- Update [Adapter Specification](SPECIFICATIONS/adapters.md) with the research result.

Acceptance:

- Each supported target has a documented detection strategy.
- Each supported target has a documented capability level.
- Unknown or unstable surfaces fall back to the generic wrapper.
- Research notes include dates and exact tested versions.

### 2. Add the Adapter Contract

Status: complete.

Tasks:

- Define `AgentAdapter`, `AdapterDetection`, and `AdapterStartInput` types.
- Implement adapter registry resolution from command array and optional `--agent` hint.
- Ensure adapters emit or enrich only normalized event metadata.
- Keep detector execution owned by `packages/detectors`.

Acceptance:

- Adapter detection is deterministic.
- Adapter labels appear on `session.started`.
- The generic wrapper remains the fallback for unknown commands.
- No adapter emits product warnings directly.

### 3. Add Identified Agent Adapters

Status: complete.

Tasks:

- Add Claude Code identified adapter.
- Add Codex CLI identified adapter.
- Add OpenCode identified adapter.
- Add Cursor basic adapter that uses generic wrapping or documented report import when direct wrapping is not practical.
- Keep every adapter compatible with the existing `onpath run --` path.

Acceptance:

- Known command shapes resolve to the expected adapter.
- Explicit `--agent <name>` can override or clarify detection.
- Unsupported agent-specific metadata does not break the session.
- Adapter changes do not alter child process exit code behavior.

### 4. Preserve the Phase 3 Baseline

Status: complete.

Tasks:

- Run `pnpm run demo:phase3` after adapter integration.
- Add adapter-focused tests that replay the Phase 3 fixture through generic and identified paths.
- Confirm warnings and reports still include repeated command, repeated failure, attempts, evidence IDs, and recovery prompt.

Acceptance:

- The Phase 3 demo still passes.
- Findings and reports remain stable enough for review.
- Event schema validation continues to pass for adapter-enriched sessions.

### 5. Update CLI and Documentation

Status: complete.

Tasks:

- Document supported adapter names and detection behavior.
- Update CLI docs for `--agent <name>` behavior.
- Add adapter limitations and fallback behavior to the runbooks.
- Refresh drift baseline after docs and code are reviewed together.

Acceptance:

- A developer can tell which adapters are supported.
- Unsupported or unknown agents have clear fallback behavior.
- `npm run docs:check` passes.

## Testing Plan

Required tests:

- Unit tests for adapter detection.
- Unit tests for explicit `--agent` hint resolution.
- Integration tests for generic fallback.
- Integration tests for each identified adapter command shape.
- Regression test for the Phase 3 stuck-loop fixture.
- Event schema tests for adapter metadata.

Required verification commands:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm format:check
npm run docs:check
pnpm run demo:phase3
```

## Security and Privacy Checks

Before Phase 4 is considered complete:

- Confirm adapters do not upload session data.
- Confirm adapters do not expose PTY control to remote clients.
- Confirm terminal snippets remain redacted before persistence.
- Confirm adapter detection does not execute untrusted commands beyond explicit research or user-run commands.
- Confirm path redaction behavior remains intact in reports.

## Deliverables

- Current adapter research notes in [Adapter Specification](SPECIFICATIONS/adapters.md).
- Shared adapter contract and registry in `packages/adapters`.
- Identified adapters for Claude Code, Codex CLI, OpenCode, and Cursor basic.
- CLI integration for adapter detection and `--agent`.
- Adapter unit tests, CLI metadata persistence tests, and Phase 3 demo regression.
- Updated tracker and drift baseline.

## Phase 4 Exit Criteria

Phase 4 is done when:

- Supported agent command shapes resolve through adapter detection.
- Unknown commands still run through the generic wrapper.
- Adapter labels are persisted in session metadata.
- Findings, warnings, reports, and SQLite persistence match the existing contracts.
- The Phase 3 demo still passes.
- Required tests and repository checks pass.
- Drift baseline is refreshed only after mapped docs are reviewed.

## Handoff to Phase 5

Phase 5 should prepare public distribution and open-core boundaries:

1. Add official binary packaging.
2. Add token client behavior for official distribution features.
3. Define signed detector pack format.
4. Add pro loader interface.
5. Publish public docs and support policy.
