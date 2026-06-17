# Phase 6 Security and Privacy Review

## Goal

Capture the cross-cutting constraints that every later expansion stream must satisfy before implementation starts.

Status: complete for Phase 6 planning.

## Non-Negotiable Baseline

- `onpath run -- <command>` remains local-first.
- Phase 3 demo remains the public stuck-loop regression.
- Public deterministic detectors run without cloud, token service, semantic inference, dashboard sync, or team policy services.
- Private implementation must not be bundled in public release artifacts.
- Local reports remain available offline.

## Stream Classifications

| Stream | Default Classification | Remote Contact Allowed By Default | Public Source Role |
| --- | --- | --- | --- |
| Semantic detector | Paid/pro | No | Interfaces, fixtures, mocks |
| Team policy engine | Mixed local/team | No | Local schema and evaluator |
| Dashboard sync | Paid/cloud | No | Payload types, preview, mocks |
| Organization analytics | Paid/cloud | No | Aggregate definitions, fixtures |
| Cloud API | Paid/service | No | Client interfaces and mocks |
| IDE extensions | Public or paid | No | Local read-only protocol |

## Required Reviews

Before any stream ships:

- Threat model for data flow and execution authority.
- Privacy review for stored and transmitted fields.
- Redaction review for terminal output, command text, and paths.
- Offline behavior review.
- Release artifact review for private code exclusion.
- Documentation drift review.

## Upload Rules

No future feature may upload:

- Raw terminal output by default.
- Raw file paths by default.
- License token values.
- Local SQLite databases.
- Markdown reports without explicit user action.
- Private repository content for analytics.

Any support bundle that includes stronger evidence must show a preview and require explicit confirmation.

## Execution Rules

Cloud, analytics, sync, dashboard, MCP, and IDE surfaces must not:

- Write to PTY remotely.
- Execute shell commands remotely.
- Hide the command that will be run.
- Change policy in a way that silently weakens local privacy.

## Evidence and Testing

Every later stream needs at least one of:

- Evaluation fixtures.
- Mock service tests.
- Integration smoke tests.
- Golden report tests.

Every later stream must also preserve:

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
