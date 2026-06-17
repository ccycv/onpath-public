# Phase 6 Evaluation Fixture Catalog

## Goal

Define the future fixtures and smoke tests required before Phase 7-12 streams can ship.

Status: complete for planning.

The current executable baseline remains:

```bash
pnpm run demo:phase3
```

## Existing Baseline Fixture

| Fixture | Path | Purpose |
| --- | --- | --- |
| Phase 3 stuck loop | `examples/stuck-loop-fixture` | Proves repeated command and repeated failure detection with four unchanged failing attempts. |

## Planned Semantic Fixtures

Phase 7 added:

- `semantic-stuck-reasoning`: different commands, same failed reasoning loop.
- `legitimate-exploration`: varied commands that narrow the problem and should not trigger.
- `redaction-before-inference`: terminal output with secret-like values proving remote payloads are redacted.

Future private or pro inference work should add:

- `offline-semantic-disabled`: semantic unavailable while deterministic detectors still pass.

## Planned Policy Fixtures

Phase 8 added tests covering:

- `policy-project-bypass`: project policy bypasses a matching repeated failure with an explicit reason.
- `policy-bypass-reason`: bypass requires and records a reason.
- `policy-precedence`: CLI, project, user, team, and default precedence are deterministic.
- `policy-restrictiveness`: more restrictive actions win within the same source.

Future hosted team-policy work should add:

- `policy-team-enrollment`: team policy applies only after explicit enrollment.

## Sync Fixtures

Phase 9 added tests covering:

- `sync-preview-redaction`: preview output matches uploaded payload fields.
- `sync-off-by-default`: monitored sessions produce no queued payloads unless enabled.
- `sync-offline-queue`: failed mock sends retain queue entries without breaking local reports.
- `sync-retry-backoff`: retry attempts update exponential backoff metadata.
- `support-bundle-confirmation`: stronger support bundle payloads require explicit confirmation.

## Planned Analytics Fixtures

Phase 10 adds local analytics coverage for:

- `analytics-aggregate-only`: metrics exclude raw command text and snippets.
- `analytics-threshold-suppression`: small sample sizes are suppressed.
- `analytics-retention-delete`: deleted summaries disappear from aggregates.
- `analytics-no-individual-ranking`: outputs cannot rank developers.

## Cloud Fixtures

Phase 11 added tests covering:

- `cloud-entitlement-offline`: offline entitlement check returns explicit status.
- `cloud-rate-limit`: client handles rate limits without affecting local monitoring.
- `cloud-pack-manifest`: signed pack metadata fetch verifies through detector-pack verifier.
- `cloud-no-local-dependency`: `onpath run` works when cloud mocks are disabled.
- `cloud-origin-allow-list`: tokens are not sent to unapproved origins.
- `cloud-upload-redaction`: upload endpoints accept only redacted sync/support payloads.

## IDE Fixtures

Phase 12 added tests covering:

- `ide-read-report`: extension reads a local Markdown report fixture.
- `ide-redaction-respected`: redacted paths/snippets remain redacted in editor UI.
- `ide-no-pty-write`: extension surface exposes no PTY write operation.
- `ide-offline-activation`: extension activates and displays local findings offline.

## Fixture Rules

- Fixtures must be deterministic.
- Fixtures must avoid live cloud services.
- Fixtures must not contain real secrets or private repository content.
- Any remote behavior must use local mocks.
- Golden outputs should favor evidence IDs, hashes, and redacted summaries over raw paths.
