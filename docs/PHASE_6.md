# Phase 6: Later Expansion

## Goal

Plan the post-POC expansion work after public distribution and open-core boundaries are stable.

Status: complete for later-expansion planning.

Phase 6 is not a single narrow implementation pass. It is the planning container for later product surfaces that should only begin after the local POC, adapter expansion, and distribution foundations are working.

Phase 6 implementation selected every listed work stream for follow-up planning and created dedicated future phase plans:

| Stream | Follow-Up Plan | Default Boundary |
| --- | --- | --- |
| Semantic loop detector | [Phase 7](PHASE_7_SEMANTIC_DETECTOR.md) | Paid/pro implementation with public contracts and fixtures |
| Team policy engine | [Phase 8](PHASE_8_TEAM_POLICY.md) | Local public schema plus optional paid team management |
| Dashboard sync | [Phase 9](PHASE_9_DASHBOARD_SYNC.md) | Public local payload boundary; hosted dashboard remains paid/cloud and opt-in only |
| Organization analytics | [Phase 10](PHASE_10_ORGANIZATION_ANALYTICS.md) | Paid/cloud, aggregate only |
| Cloud API | [Phase 11](PHASE_11_CLOUD_API.md) | Public client boundary with mocks; hosted service remains paid/private |
| IDE extensions | [Phase 12](PHASE_12_IDE_EXTENSIONS.md) | Public read-only snapshot boundary; packaged editor integrations can build on it later |

The cross-cutting review is recorded in [Phase 6 Security and Privacy Review](PHASE_6_SECURITY_PRIVACY_REVIEW.md).

Evaluation fixture requirements are cataloged in [Phase 6 Evaluation Fixture Catalog](PHASE_6_EVALUATION_FIXTURES.md).

## Scope

Phase 6 includes planning and sequencing for:

- Semantic loop detector.
- Team policy engine.
- Dashboard sync.
- Organization analytics.
- Cloud API.
- IDE extensions.

Phase 6 does not include:

- Replacing deterministic public detectors.
- Uploading local session data by default.
- Moving local monitoring behind a cloud dependency.
- Mixing private implementation into public source packages.
- Starting full enterprise governance before the local product is proven.

## Starting Point

Phase 6 should start only after:

- Phase 3 demo remains stable.
- Phase 4 adapters are implemented or scoped with known limits.
- Phase 5 distribution and open-core boundaries are explicit.
- Public docs explain what is local, what is paid, and what is cloud-connected.

## Work Streams

### 1. Semantic Loop Detector

Goal: detect stuck behavior that is not visible through exact repeated commands or unchanged output alone.

Tasks:

- Define the semantic detector input contract.
- Decide whether inference is local, remote, or hybrid.
- Define privacy controls and opt-in behavior.
- Add deterministic fallback evidence requirements.
- Create evaluation fixtures from real stuck-loop patterns.

Acceptance:

- Semantic findings include explainable evidence.
- Users can run public deterministic detectors without semantic analysis.
- Any remote inference path is opt-in and documented.
- Evaluation fixtures distinguish stuck loops from legitimate exploration.

### 2. Team Policy Engine

Goal: let teams define intervention rules without changing detector implementations.

Tasks:

- Define policy file format and precedence.
- Define policy actions for warn, pause, block, acknowledge, and bypass.
- Add audit event schema for policy decisions.
- Document local and team-managed policy behavior.

Acceptance:

- Policies are explainable and testable.
- Local source builds can run without team policy services.
- Policy decisions are recorded in local reports.
- Bypass behavior is explicit.

### 3. Dashboard Sync

Goal: optionally sync selected session summaries and findings for team review.

Tasks:

- Define sync payload shape.
- Separate local event data from shared summaries.
- Add opt-in controls.
- Add redaction and path privacy rules.
- Define retry and offline behavior.

Acceptance:

- No sync happens by default.
- Users can inspect what will be uploaded.
- Failed sync does not break local monitoring.
- Reports remain available offline.

### 4. Organization Analytics

Goal: aggregate team-level patterns without exposing unnecessary session content.

Tasks:

- Define aggregate metrics.
- Define minimum privacy thresholds.
- Decide retention rules.
- Document what analytics cannot infer.
- Add administrator-facing controls.

Acceptance:

- Analytics use aggregated data by default.
- Sensitive snippets are excluded or explicitly governed.
- Retention and deletion behavior are documented.
- Local user trust remains central.

### 5. Cloud API

Goal: provide the service boundary for paid packs, pro engine access, sync, dashboard, and support features.

Tasks:

- Define API authentication and entitlement model.
- Define endpoints for detector packs, pro engine metadata, sync, and support status.
- Add rate limits and error handling.
- Keep public source clients testable without the live service.

Acceptance:

- Public client tests use local mocks or fixtures.
- Offline behavior remains clear.
- Cloud API does not become required for local monitoring.
- Entitlement errors are explicit.

### 6. IDE Extensions

Goal: expose OnPath findings and reports in editor workflows.

Tasks:

- Decide initial IDE target order.
- Define local communication with OnPath.
- Avoid exposing PTY control through editor surfaces.
- Show findings, evidence, reports, and recovery prompts.
- Respect local redaction settings.

Acceptance:

- IDE extension reads local findings safely.
- No direct remote PTY control is introduced.
- Findings remain explainable.
- CLI remains the source of truth for monitoring behavior.

## Planning Gates

Before any Phase 6 stream starts implementation:

- Create a dedicated implementation phase or milestone for that stream.
- Update requirements and specifications.
- Define privacy and security constraints.
- Define tests and evaluation fixtures.
- Confirm whether the stream is public, paid, or private.

Status: complete for planning gates. Each selected stream now has a dedicated follow-up phase document, requirements traceability, specification coverage, and security/privacy constraints.

## Testing Plan

Phase 6 testing should be defined per stream, but every stream should preserve:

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

Additional expected test categories:

- Semantic detector evaluation fixtures.
- Policy decision tests.
- Sync privacy tests.
- Cloud client mock tests.
- IDE integration smoke tests.

## Security and Privacy Checks

Before any Phase 6 stream ships:

- Confirm local monitoring still works offline.
- Confirm uploads are opt-in and documented.
- Confirm private data is redacted or excluded.
- Confirm team/admin controls cannot silently weaken user privacy.
- Confirm cloud and IDE surfaces cannot write to PTY or execute shell commands without explicit local user intent.

## Deliverables

- Dedicated implementation plan for each selected stream: complete.
- Updated requirements and specifications: complete.
- Privacy and security review notes: complete.
- Evaluation fixture or integration smoke-test requirements: complete in each follow-up plan and the fixture catalog.
- Updated tracker and drift baseline: complete after verification.

## Phase 6 Exit Criteria

Phase 6 is done only when each selected later stream has either:

- A completed implementation with tests, docs, and verification, or
- A dedicated follow-up phase plan with clear scope, risks, and acceptance criteria.

The local POC baseline remains non-negotiable: `pnpm run demo:phase3` should continue to pass unless a later phase intentionally replaces it with a stronger public demo.

Current Phase 6 result:

- Every selected stream has a dedicated follow-up phase plan.
- No cloud, sync, analytics, semantic inference, team policy service, or IDE runtime code was implemented in public source as part of Phase 6. Later phases implemented public boundaries for semantic contracts, local policy, local sync, Cloud API clients, and read-only IDE snapshots while keeping hosted/private services out of source builds.
- The local POC baseline remains the required regression gate.
