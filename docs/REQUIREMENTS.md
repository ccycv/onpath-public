# Requirements

## POC Acceptance Criteria

The POC is acceptable when:

- A developer can run `onpath run -- <agent-command>`.
- OnPath captures commands, terminal output, file changes, elapsed time, and session metadata.
- Repeating the same failing test four times with unchanged failure output produces a warning.
- The warning includes repeated command, repeated failure signature, attempt count, elapsed time, and a recovery prompt.
- The session produces a local Markdown report.
- The implementation can run fully offline after dependencies are installed.
- `npm run docs:check` passes before release.

## Functional Requirements

| ID | Requirement | Priority | Notes |
| --- | --- | --- | --- |
| FR-001 | Provide `onpath run -- <command>` to run an agent under monitoring. | P0 | First POC command. |
| FR-002 | Capture session lifecycle events. | P0 | Start, stop, duration, cwd, tool name. |
| FR-003 | Capture command execution attempts and exit results. | P0 | Through PTY parsing and shell markers where possible. |
| FR-004 | Capture terminal output snippets and normalized failure signatures. | P0 | Redact secrets before persistence. |
| FR-005 | Capture file changes during a monitored session. | P0 | Use watcher snapshots and hashes. |
| FR-006 | Persist events to local SQLite. | P0 | Append-only event stream plus indexed summaries. |
| FR-007 | Run repeated command detector. | P0 | Trigger after configurable threshold. |
| FR-008 | Run repeated failure detector. | P0 | Trigger on stable output signature. |
| FR-009 | Run no-progress detector. | P1 | Use configured elapsed-time budgets plus repeated command or repeated edit evidence. |
| FR-010 | Emit warning, pause, or block intervention. | P0 | Warning first; pause/block configurable later. |
| FR-011 | Generate local Markdown session report. | P0 | Include timeline, findings, suggestions. |
| FR-012 | Provide configuration file and project defaults. | P1 | YAML or JSON; include thresholds. |
| FR-013 | Provide basic license/token client. | P1 | Official binary token check, no false security claims. |
| FR-014 | Provide MCP server boundary for session status and reports. | P2 | Local-only, read-only tools/resources/prompts; mutating acknowledge remains future explicit design. |
| FR-015 | Support native adapters for selected agents. | P2 | After generic wrapper proves POC. |
| FR-016 | Define semantic loop detection boundary. | Future | Opt-in inference only; public deterministic detectors remain available. |
| FR-017 | Provide local policy engine. | P2 | JSON policies, local evaluation, audit events; hosted team policy remains future explicit enrollment. |
| FR-018 | Provide optional dashboard sync boundary. | P2 | Previewable, redacted, opt-in payloads and local queue only; hosted upload remains future/private. |
| FR-019 | Provide local organization analytics boundary. | P2 | Aggregate redacted sync queue payloads with privacy thresholds; no individual scoring. Hosted analytics remains future/private. |
| FR-020 | Provide Cloud API client boundary. | P2 | Typed entitlements, packs, sync, support, mocks, and offline behavior; not required for local monitoring. |
| FR-021 | Provide IDE extension read-only boundary. | P2 | Read local findings and reports without PTY, shell, upload, or policy mutation controls. |

## Non-Functional Requirements

| ID | Requirement | Priority | Notes |
| --- | --- | --- | --- |
| NFR-001 | Local-first operation. | P0 | No cloud sync by default. |
| NFR-002 | Privacy-preserving storage. | P0 | Redaction, local paths, opt-in sharing. |
| NFR-003 | Deterministic detectors. | P0 | Basic POC detectors should not require LLM calls. |
| NFR-004 | Low overhead. | P0 | Monitoring should not noticeably slow common CLI work. |
| NFR-005 | Cross-platform target. | P1 | macOS/Linux first, Windows support planned and tested before release. |
| NFR-006 | Explainability. | P0 | Findings must show evidence and thresholds. |
| NFR-007 | Recoverability. | P0 | Reports should be useful after crashed sessions. |
| NFR-008 | Drift protection. | P0 | Docs and code maps must be checked in CI. |

## Traceability Matrix

| Requirement | Primary Docs |
| --- | --- |
| FR-001, FR-010 | [CLI Specification](SPECIFICATIONS/cli.md) |
| FR-002 to FR-006 | [Event Schema Specification](SPECIFICATIONS/event-schema.md), [Architecture](ARCHITECTURE.md) |
| FR-007 to FR-009 | [Detector Specification](SPECIFICATIONS/detectors.md) |
| FR-011 | [CLI Specification](SPECIFICATIONS/cli.md), [Testing Runbook](RUNBOOKS/testing.md) |
| FR-012 | [Development Runbook](RUNBOOKS/development.md) |
| FR-013 | [Licensing and Open-Core Specification](SPECIFICATIONS/licensing-open-core.md) |
| FR-014 | [MCP Server Specification](SPECIFICATIONS/mcp-server.md) |
| FR-015 | [Adapter Specification](SPECIFICATIONS/adapters.md) |
| FR-016 | [Detector Specification](SPECIFICATIONS/detectors.md), [Phase 7 Plan](PHASE_7_SEMANTIC_DETECTOR.md) |
| FR-017 | [Policy Engine Specification](SPECIFICATIONS/policy-engine.md), [Phase 8 Plan](PHASE_8_TEAM_POLICY.md) |
| FR-018, FR-019 | [Sync and Analytics Specification](SPECIFICATIONS/sync-and-analytics.md), [Phase 9 Plan](PHASE_9_DASHBOARD_SYNC.md), [Phase 10 Plan](PHASE_10_ORGANIZATION_ANALYTICS.md) |
| FR-020 | [Cloud API Specification](SPECIFICATIONS/cloud-api.md), [Phase 11 Plan](PHASE_11_CLOUD_API.md) |
| FR-021 | [IDE Extensions Specification](SPECIFICATIONS/ide-extensions.md), [Phase 12 Plan](PHASE_12_IDE_EXTENSIONS.md) |
| NFR-001 to NFR-007 | [Security Runbook](RUNBOOKS/security.md), [Architecture](ARCHITECTURE.md) |
| NFR-008 | Documentation should stay aligned with code changes. |

## Explicit Non-Requirements for POC

- No cloud dashboard.
- No hosted organization analytics dashboard.
- No billing portal.
- No full IDE extension.
- No AI-generated semantic analysis requirement.
- No PR review bot.
- No team policy engine.
