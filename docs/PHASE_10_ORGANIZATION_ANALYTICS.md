# Phase 10: Organization Analytics

## Goal

Aggregate team-level patterns without exposing unnecessary session content.

Status: complete for the public local analytics boundary.

Analytics should help teams understand where agents get stuck while preserving developer trust and minimizing content collection.

## Product Boundary

Public source may include:

- Aggregate metric names.
- Local aggregation helpers over redacted sync queue payloads.
- Privacy threshold definitions.
- Retention and deletion filters.
- CLI summary output.
- Aggregate fixture tests.

Paid or private surfaces may include:

- Hosted analytics dashboard.
- Team and organization trend views.
- Hosted retention controls.
- Admin export and deletion workflows.

## Scope

Included:

- Define aggregate metrics.
- Define privacy thresholds and suppression rules.
- Define retention and deletion expectations.
- Document what analytics cannot infer.
- Add local aggregate CLI summaries for public-source validation.

Excluded:

- Individual productivity scoring.
- Ranking developers by agent outcomes.
- Uploading raw snippets for aggregate analytics.
- Analytics without opt-in sync enrollment.

## Metrics

Initial aggregate metrics:

- Sessions monitored.
- Findings by detector ID and severity.
- Repeated command attempts by hashed command family.
- Policy action counts.
- Phase 3-style stuck-loop rate for opted-in sessions.

Metrics must be suppressible when sample size is below the configured privacy threshold.

## Testing Plan

Required:

- Aggregation fixture tests.
- Privacy threshold tests.
- Retention and deletion tests using queued payload fixtures.
- Negative tests proving snippets are excluded.
- Documentation tests through drift checks.

## Acceptance

- Analytics use aggregated data by default.
- Sensitive snippets are excluded or explicitly governed.
- Retention and deletion behavior are documented.
- Local user trust remains central.
- No analytics feature is required for local monitoring.

## Risks

- Aggregates being re-identified in small teams.
- Metrics being misused as individual performance scores.
- Retention defaults outliving user expectations.

## Handoff

Phase 10 public source work is complete when local queue aggregation, privacy threshold suppression, retention filtering, deletion filtering, raw-data exclusion tests, CLI summary output, and documentation drift checks pass. Hosted analytics dashboards and admin workflows remain private/service follow-up work.
