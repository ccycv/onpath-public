# Phase 7: Semantic Loop Detector

## Goal

Add semantic stuck-loop detection after the deterministic public detector baseline is stable.

Status: complete for public semantic detector boundary.

Semantic detection should identify repeated intent, circular reasoning, and unproductive exploration that exact command or output matching cannot catch.

Phase 7 implements the public, testable semantic boundary. It does not ship a private inference implementation or enable semantic analysis by default.

## Implemented Shape

Phase 7 added:

```text
packages/detectors semantic config, request, fixture, and mock-client helpers
examples/semantic-loop-fixtures/
packages/reporter semantic finding rendering
```

Public source now includes:

- `SemanticDetectorInput`
- `SemanticDetectorConfig`
- `SemanticInferenceRequest`
- `SemanticInferenceClient`
- `SemanticDetectorFinding`
- `validateSemanticDetectorConfig`
- `buildSemanticInferenceRequest`
- `detectSemanticLoop`
- `validateSemanticEvaluationFixture`
- `evaluateSemanticFixture`

Semantic inference remains disabled by default. Remote and hybrid modes require explicit `remoteOptIn: true`.

## Product Boundary

Phase 7 is a paid/pro stream unless a later decision explicitly moves a small deterministic subset into public source.

Public source may include:

- Semantic detector input and result interfaces.
- Evaluation fixture format.
- Privacy and opt-in controls.
- Mock inference clients for tests.

Private or paid surfaces may include:

- Semantic inference implementation.
- Advanced recovery prompt generation.
- Private evaluation corpora.
- Signed semantic detector packs.

## Scope

Included:

- Define semantic detector input contract.
- Define inference mode: `disabled`, `local`, `remote`, or `hybrid`.
- Require opt-in for any remote inference.
- Require deterministic fallback evidence.
- Add evaluation fixtures for legitimate exploration and stuck loops.
- Add explainability rules for semantic findings.

Excluded:

- Uploading session content by default.
- Replacing public repeated-command or repeated-failure detectors.
- Blocking local monitoring when semantic analysis is unavailable.
- Shipping private model prompts or private inference code in public source.

## Implementation Sequence

1. Add semantic detector contract: complete.
2. Add configuration surface for inference mode and redaction: complete.
3. Add fixture schema and golden evaluation cases: complete.
4. Add mock inference client tests: complete.
5. Add private implementation behind the pro loader: intentionally deferred; public source exposes the boundary only.
6. Add report rendering for semantic findings: complete.

## Evidence Requirements

Every semantic finding must include:

- Source event IDs.
- Redacted excerpts or hashes used as evidence.
- Explanation of the repeated intent or circular behavior.
- Deterministic supporting evidence when available.
- Inference mode used.
- Whether any remote service was contacted.

## Testing Plan

Required:

- Unit tests for semantic input validation.
- Golden fixture tests for stuck versus not-stuck sessions.
- Privacy tests proving redaction happens before remote inference.
- Offline tests proving semantic unavailability does not break public detectors.
- Report tests for explainable semantic findings.

The Phase 3 demo remains the public regression baseline.

Implemented fixtures:

- `examples/semantic-loop-fixtures/semantic-stuck-reasoning.json`
- `examples/semantic-loop-fixtures/legitimate-exploration.json`
- `examples/semantic-loop-fixtures/redaction-before-inference.json`

## Acceptance

- Public deterministic detectors still run without semantic analysis.
- Remote inference is disabled by default and opt-in only.
- Semantic findings are explainable and cite evidence.
- Evaluation fixtures distinguish stuck loops from legitimate exploration.
- Source-build tests pass without private services or tokens.

Status: complete.

Evidence:

- `runDetectors` remains deterministic and does not call semantic inference.
- `detectSemanticLoop` returns no findings when disabled or when no inference client is available.
- Remote semantic config throws unless `remoteOptIn: true`.
- Semantic inference requests redact and truncate evidence before mock remote clients receive it.
- Reports render semantic explanation, inference mode, remote contact state, and deterministic support IDs.

## Risks

- False positives against legitimate debugging exploration.
- Sensitive snippets reaching remote inference.
- Private implementation leaking into public release artifacts.
- Semantic confidence being mistaken for proof.

## Handoff

Phase 7 handoff is complete for the public boundary. Future private or pro work can implement the inference client behind the pro loader without changing the public fixture and privacy contracts.
