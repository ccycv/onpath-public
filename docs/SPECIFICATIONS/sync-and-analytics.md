# Sync and Analytics Specification

## Scope

Dashboard sync and organization analytics are paid/cloud-oriented capabilities. Public source includes the Phase 9 opt-in sync payload boundary, local preview command, local queue helpers, mock client tests, and the Phase 10 local aggregate analytics boundary over redacted sync queues. Hosted dashboards, team workspace storage, entitlement checks, live uploaders, and hosted organization analytics remain future/private surfaces.

Sync must remain opt-in and must not be required for local monitoring.

## Sync Payloads

Implemented sync payload classes:

```ts
type SyncPayload =
  | SessionSummaryPayload
  | FindingSummaryPayload
  | ReportSummaryPayload
  | PolicyDecisionSummaryPayload
  | InterventionRequestedSummaryPayload
  | InterventionResolvedSummaryPayload
  | SupportBundlePayload;
```

Finding summaries should prefer counts, hashes, timestamps, detector IDs, severities, and redacted evidence summaries. Raw terminal output and raw paths are excluded by default.

Implemented package:

- `@onpath/sync-client` validates payloads with Zod.
- `buildSyncPayloadsFromEvents` converts local `session.started`,
  `detector.finding`, `report.generated`, `policy.decision`,
  `intervention.requested`, and `intervention.resolved` events into redacted
  summaries.
- `buildSupportBundlePayload` requires explicit support consent and still excludes raw data in public source.
- Payloads carry `rawIncluded: false`, `redactionMode`, `destination: "official-cloud"`, and `schemaVersion: 1`.
- Intervention payloads carry only safe action state such as finding id, mode,
  resolution (`accepted`, `bypassed`, `continued`, `blocked`, or `stopped`),
  and message hash. They do not include raw terminal output, command text,
  paths, or recovery prompt text.

## Preview Requirement

Before upload, users must be able to inspect the exact payload or a faithful redacted preview. Phase 9 implements `onpath sync preview --db <events.sqlite> --session <id>`, which renders the same payload objects that `onpath sync enqueue` stores locally.

Tests prove previewed fields match queued fields and that raw command text, raw paths, terminal excerpts, and un-hashed summaries are absent.

## Offline Behavior

- Sync is disabled by default.
- Failed sync does not break local monitoring.
- Queued payloads require documented retention.
- Users must be able to clear queued payloads.

Phase 9 queue helpers store entries in `sync-queue.json` when explicitly requested. Each entry tracks `attempts`, `queuedAt`, and `nextAttemptAt`. Failed mock sends update exponential backoff metadata and retain the payload. Successful mock sends remove sent entries. Source builds include no automatic queue flushing and no real remote uploader.

## Analytics Metrics

Implemented Phase 10 local aggregate metrics:

- Sessions monitored.
- Findings by detector ID and severity.
- Repeated command attempts by hashed command family.
- Policy action counts.
- Intervention action counts.
- Intervention resolution counts.
- Blocked session count.
- Sessions saved by detector.
- Phase 3-style stuck-loop rate for queued sessions.

Analytics must suppress or coarsen values below a configured privacy threshold.

Implemented package and command:

- `@onpath/analytics` validates aggregate output with Zod and consumes only redacted `@onpath/sync-client` payloads.
- `onpath analytics summarize --queue <path>` reads an explicit local queue file or directory.
- `--privacy-threshold <n>` suppresses small-sample metrics.
- `--retention-days <n>` filters queued payloads by age.
- `--delete-session <id...>` excludes selected session IDs from the aggregate.
- `--deleted-sessions <path>` reads `.onpath/deleted-sessions.json` markers written by `onpath data delete` and excludes those session IDs from the aggregate.
- `--json` emits machine-readable aggregate output.

The public implementation does not compute individual developer rankings, raw transcript analytics, or hosted dashboard trends.

## Prohibited Uses

- Individual developer ranking.
- Uploading raw snippets for aggregate analytics by default.
- Inferring private repository content from aggregate displays.

## Testing Requirements

- Payload schema tests.
- Redaction preview tests.
- Offline queue tests.
- Retry and backoff tests with local mocks.
- Negative tests proving sync is off by default.
- Aggregate fixture tests for Phase 10.
- Privacy threshold, retention, deletion, and raw-data exclusion tests for Phase 10.
