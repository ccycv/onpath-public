# Phase 9: Dashboard Sync

## Goal

Optionally sync selected session summaries and findings for team review.

Status: complete for public opt-in sync boundary.

Dashboard sync must preserve local-first trust: no upload occurs unless the user or enrolled team explicitly enables it.

## Product Boundary

Public source may include:

- Sync payload interfaces.
- Local preview command for upload contents.
- Redaction and path privacy rules.
- Mock sync client tests.

Paid or private surfaces may include:

- Hosted dashboard.
- Team workspace storage.
- Entitlement checks.
- Support workflows around synced sessions.

## Scope

Included:

- Define sync payload shape.
- Separate local raw events from shared summaries.
- Add opt-in controls.
- Define retry, backoff, and offline behavior.
- Add previewable redaction output.

Implemented in public source:

- `packages/sync-client` defines sync payload schemas for `finding-summary`, `report-summary`, `policy-decision`, and explicit `support-bundle` payloads.
- `onpath sync preview --db <events.sqlite> --session <id>` prints the exact redacted payloads that would be queued.
- `onpath sync enqueue --db <events.sqlite> --session <id> --queue <path>` stores selected payloads in a local queue and records local `sync.queued` audit events.
- Queue helpers implement local retention, clear, and mock retry/backoff behavior.
- No real dashboard endpoint, hosted storage, or background upload is included in public source.

Excluded:

- Background upload by default.
- Raw terminal transcript upload without explicit policy.
- Sync failure blocking local monitoring.
- Organization analytics beyond explicitly synced summaries.

## Upload Classes

Initial payload classes:

- `finding-summary`: detector ID, severity, timestamps, counts, evidence hashes.
- `report-summary`: report metadata and local report hash.
- `policy-decision`: action, rule ID, reason, timestamps.
- `support-bundle`: explicit user-requested bundle with stronger confirmation.

Raw command text, file paths, and terminal excerpts must be excluded by default.

## Testing Plan

Completed:

- Payload schema tests.
- Redaction preview tests.
- Offline queue tests.
- Retry and backoff tests using local mocks.
- Negative tests proving sync is off by default.

## Acceptance

- No sync happens by default.
- Users can inspect what will be uploaded through `onpath sync preview`.
- Failed sync does not break local monitoring because sync is outside `onpath run` and queue flushing is mockable.
- Reports remain available offline.
- Sensitive snippets are excluded unless an explicit support flow allows them.

## Risks

- Upload previews drifting from actual uploads.
- Team enrollment surprising solo users.
- Retry queues retaining data longer than expected.

## Handoff

Phase 10 local analytics can consume the explicit redacted queue payloads from this phase. Any future hosted dashboard uploader must reuse the previewed payload objects and preserve explicit opt-in.
