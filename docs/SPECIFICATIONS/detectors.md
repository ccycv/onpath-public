# Detector Specification

## Detector Contract

Each detector consumes a session event window and returns zero or more findings.

```ts
type DetectorInput = {
  sessionId: string;
  events: OnPathEvent[];
  config: DetectorConfig;
  now: string;
};

type DetectorFinding = {
  detectorId: string;
  severity: "info" | "warning" | "critical";
  confidence: number;
  evidenceEventIds: string[];
  title: string;
  summary: string;
  recoveryPrompt?: string;
  filePathHash?: string;
  fileChangeCount?: number;
};
```

Public POC detectors should be deterministic and fast.

## Semantic Detector Boundary

Semantic loop detection is implemented as a public boundary in [Phase 7](../PHASE_7_SEMANTIC_DETECTOR.md). It does not replace the deterministic public detector baseline.

Implemented public contract:

```ts
type SemanticDetectorInput = DetectorInput & {
  inferenceMode: "disabled" | "local" | "remote" | "hybrid";
  redactionMode: "strict" | "balanced";
  evidenceBudget: {
    maxEvents: number;
    maxExcerptCharacters: number;
  };
};

type SemanticDetectorFinding = DetectorFinding & {
  inferenceMode: "local" | "remote" | "hybrid";
  explanation: string;
  remoteContacted: boolean;
  deterministicSupportEventIds: string[];
};
```

Requirements:

- `disabled` must be the default for public source builds.
- Remote inference must be opt-in.
- Redaction must happen before any remote inference request.
- Findings must cite event IDs and explain the repeated intent or circular behavior.
- Public repeated-command and repeated-failure detectors must continue to work without semantic analysis.

Implementation notes:

- `runDetectors` remains deterministic and does not invoke semantic inference.
- `detectSemanticLoop` is a separate async boundary that accepts a mockable `SemanticInferenceClient`.
- Remote and hybrid inference modes require `remoteOptIn: true`.
- The public source includes fixture validation and evaluation helpers.
- Private inference implementations remain outside public source.

## POC Detectors

### Repeated Command

Trigger when the same normalized command appears at least `threshold` times in one session.

Default threshold: 4

Evidence:

- Command hash.
- Command display text.
- Attempt event IDs.
- First and latest attempt timestamps.

### Repeated Failure Output

Trigger when the same command hash and output signature appear at least
`threshold` times, or when the same live terminal output signature repeats at
least `threshold` times before the wrapped command exits.

Default threshold: 4

Evidence:

- Command hash.
- Output signature.
- Redacted failure excerpt.
- Attempts and elapsed time.

Live behavior:

- `terminal.output` chunks are normalized and counted by output signature.
- A live terminal-output finding uses the same `repeated-failure-output`
  detector id so policy and recovery behavior stay consistent.
- If a later `command.ended` event produces the same output signature, the
  runtime deduplicates the warning.

### Same Error Signature

Trigger when the same output signature appears across different commands.

Default threshold: 3

This is useful when an agent tries many variants but hits the same root error.

Status: planned deterministic extension. The public POC currently covers repeated command, repeated failure output, repeated file edits, time budget exceeded, and no-progress sessions.

### Repeated File Edits

Trigger when the same file changes repeatedly without a successful command between the first and latest edit.

Default threshold: 5 changes

Evidence:

- File path hash.
- File change count.
- Attempt event IDs.
- First and latest edit timestamps.

### No-Progress Session

Trigger when elapsed time exceeds a configured budget, no command has completed successfully, and repeated command or repeated file-edit evidence exists.

Default: disabled until configured

Evidence:

- Session start and latest budget evidence.
- Strongest repeated command or repeated file-edit evidence.
- Elapsed time.
- Configured time budget.

### Time Budget Exceeded

Trigger when session duration exceeds `--time-budget`.

Default: disabled until configured

## Severity Rules

| Severity   | Meaning                                   | POC Action                  |
| ---------- | ----------------------------------------- | --------------------------- |
| `info`     | Weak signal or early warning.             | Report only.                |
| `warning`  | Likely stuck behavior.                    | Print warning.              |
| `critical` | Configured policy says to pause or block. | Pause/block if mode allows. |

## Recovery Prompt Template

Repeated failure prompt:

```text
Stop editing. Explain why this command is still producing the same failure.
Command: <command>
Failure: <failure-excerpt>
Identify the exact branch, assertion, fixture, or dependency responsible before making another change.
```

## Testing Requirements

- Unit tests for every detector.
- Fixture-driven tests for terminal output normalization.
- Golden tests for recovery prompt text.
- Integration test for the four-attempt POC scenario.
- Semantic evaluation fixtures must include both stuck and legitimate-exploration sessions.

## False Positive Controls

- Ignore repeated commands while user input is active unless the session is agent-driven.
- Avoid warning on watch-mode test runners unless output signatures repeat across completed attempts.
- Let config exclude commands or paths.
- Require unchanged failure signatures for the strongest POC warning.
