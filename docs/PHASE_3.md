# Phase 3: POC Demonstration

## Goal

Demonstrate the exact stuck-loop scenario using the Phase 2 local POC core.

Status: complete for POC demonstration.

Phase 3 is complete when a developer can run a deterministic demo command that:

- Executes a fixture project through `onpath run --`.
- Captures four unchanged failing test attempts.
- Emits the repeated failure warning and recovery prompt.
- Saves a local Markdown report artifact suitable for POC review.

## Scope

Phase 3 includes:

- A small fixture project with a deliberately failing test.
- A scripted stand-in agent that repeats the same failing test command.
- A documented demo command for `onpath run --`.
- Captured evidence for four unchanged attempts.
- Warning and recovery prompt verification.
- A saved Markdown report artifact.
- Demo-focused tests or smoke checks that prove the scenario remains reproducible.

Phase 3 does not include:

- Native Claude Code, Codex CLI, OpenCode, or Cursor adapters.
- MCP server implementation.
- Cloud sync.
- License/token runtime enforcement.
- Semantic or LLM-based loop analysis.
- Dashboard or organization analytics.
- New detector packs beyond the Phase 2 repeated command and repeated failure detectors.

## Starting Point

Phase 2 already provides:

- `onpath run -- <command>` CLI execution.
- PTY support with direct process fallback.
- Command attempt capture through explicit shell markers.
- Terminal output persistence with redaction.
- Local SQLite sessions, events, findings, and reports.
- Repeated command and repeated failure detectors with default threshold `4`.
- Deterministic warning and recovery prompt output.
- Local Markdown report generation.

Phase 3 should avoid changing those contracts unless the demo exposes a real implementation gap.

## Demo Design

Use a fixture that is intentionally simple, fast, and offline.

Recommended shape:

```text
examples/stuck-loop-fixture
examples/stuck-loop-fixture/package.json
examples/stuck-loop-fixture/src/
examples/stuck-loop-fixture/test/
examples/stuck-loop-fixture/scripts/stuck-agent.mjs
artifacts/phase-3/
```

Implemented shape:

```text
examples/stuck-loop-fixture/package.json
examples/stuck-loop-fixture/test/auth-status.test.mjs
examples/stuck-loop-fixture/scripts/stuck-agent.mjs
scripts/run-phase-3-demo.mjs
artifacts/phase-3/session-report.md
artifacts/phase-3/transcript.txt
artifacts/phase-3/verification.json
```

Run the demo with:

```bash
pnpm run demo:phase3
```

The fixture should contain one deterministic failing test. The failure should be clear enough for a POC reviewer to understand without reading the code, such as an expected value mismatch.

The scripted stand-in agent should:

- Run the same failing test command four times.
- Emit `ONPATH_COMMAND_START` and `ONPATH_COMMAND_END` markers around each attempt.
- Preserve the unchanged failure output signature.
- Exit with the child command failure status after the repeated attempts.
- Avoid network calls, sleeps longer than necessary, or nondeterministic output.

## Implementation Sequence

### 1. Add the Fixture Project

Status: complete.

Tasks:

- Create a fixture under `examples/stuck-loop-fixture`.
- Add a deterministic failing test.
- Keep fixture dependencies minimal and workspace-friendly.
- Ensure the test command fails quickly and consistently.

Acceptance:

- Running the fixture test directly fails with the same relevant output every time.
- The fixture does not depend on network access.
- The fixture is small enough to inspect during a demo.

### 2. Add the Scripted Stand-In Agent

Status: complete.

Tasks:

- Add a script that repeats the same failing test command four times.
- Emit OnPath command markers around every attempt.
- Keep stdout and stderr faithful to the underlying test process.
- Return a non-zero exit code when the test remains failed.

Acceptance:

- The script produces four command attempts.
- All four attempts use the same command hash.
- All four attempts produce the same failure signature.
- The script is suitable for integration tests and manual demos.

### 3. Add a Stable Demo Command

Status: complete.

Tasks:

- Add a root script such as `demo:phase3`.
- Build the workspace before running the demo when needed.
- Run the fixture through `onpath run --`.
- Set threshold `4`.
- Write the report to a predictable artifact path.
- Keep generated session data out of normal source paths where practical.

Acceptance:

- A developer can run one command after dependencies are installed.
- The command produces the expected warning.
- The command writes a report artifact.
- Re-running the command replaces or clearly separates prior demo artifacts.

### 4. Capture Reviewable Artifacts

Status: complete.

Tasks:

- Save the Markdown report under `artifacts/phase-3/` or another documented demo artifact path.
- Capture a short transcript or fixture output summary if useful for POC review.
- Record the exact demo command in the root README or a runbook.
- Ensure artifact paths do not capture private local paths unless path redaction is intentionally disabled for the fixture.

Acceptance:

- The saved report includes session metadata, command attempts, detector findings, evidence IDs, and recovery prompt.
- The artifact can be opened without running the demo.
- The artifact demonstrates the repeated failure loop plainly.

### 5. Verify the Detector Contract

Status: complete.

Tasks:

- Assert the repeated command detector triggers at four unchanged attempts.
- Assert the repeated failure detector triggers at four unchanged output signatures.
- Assert warning output includes the command, attempt count, failure evidence, and recovery prompt.
- Assert SQLite records sessions, events, findings, and reports for the demo session.

Acceptance:

- Demo checks fail if fewer than four attempts are captured.
- Demo checks fail if the recovery prompt is missing.
- Demo checks fail if the report is not written.
- Detector behavior remains deterministic.

### 6. Update Documentation

Status: complete.

Tasks:

- Add the demo command to the README or development runbook after implementation.
- Link the artifact path from this plan or a future demo note.
- Update the tracker when Phase 3 work lands.
- Refresh the drift baseline only after reviewing the fixture, command, and docs together.

Acceptance:

- A new contributor can find and run the demo from documentation.
- The roadmap and tracker reflect Phase 3 status.
- `npm run docs:check` passes.

## Testing Plan

Required tests or smoke checks:

- Direct fixture test proves deterministic failure.
- Scripted stand-in test proves four repeated attempts.
- CLI demo smoke test proves `onpath run --` produces findings and a report.
- Report content check proves the recovery prompt and evidence are present.
- SQLite check proves sessions, events, findings, and reports were persisted.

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

After the demo command is added:

```bash
pnpm run demo:phase3
```

Current Phase 3 verification artifacts:

The demo writes local review artifacts under `artifacts/phase-3/` when run.

## Security and Privacy Checks

Before Phase 3 is considered complete:

- Confirm the fixture contains no secrets.
- Confirm the demo does not call external services.
- Confirm generated session data and artifacts are either ignored or intentionally checked in.
- Confirm report redaction behavior is appropriate for the chosen artifact path.
- Confirm the demo does not expose PTY control through any remote interface.

## Deliverables

- `examples/stuck-loop-fixture` or equivalent deterministic fixture.
- Scripted stand-in agent for four failing attempts.
- Root demo command.
- Saved Markdown report artifact.
- Demo verification checks.
- Updated README, tracker, and drift baseline.

## Phase 3 Exit Criteria

Phase 3 is done when:

- The fixture has a deterministic failing test.
- The scripted stand-in agent repeats the failing command four times.
- `onpath run --` captures all four unchanged attempts.
- The repeated command and repeated failure findings are produced.
- The warning and recovery prompt match the POC contract.
- A Markdown report artifact is saved and reviewable.
- The demo can be rerun from a clean checkout after dependencies are installed.
- Required tests and repository checks pass.
- Drift baseline is refreshed only after mapped docs are reviewed.

## Handoff to Phase 4

Phase 4 should use the Phase 3 demo as a baseline scenario while exploring richer native adapter metadata:

1. Research current Claude Code adapter surfaces.
2. Research current Codex CLI adapter surfaces.
3. Research current OpenCode adapter surfaces.
4. Research current Cursor adapter surfaces.
5. Keep all adapters behind the normalized event schema proven by the demo.
