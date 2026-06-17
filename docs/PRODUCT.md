# Product Scope

## Product

OnPath is a local safety and progress monitor for AI coding agents. It watches a coding-agent session and detects when the agent is looping, repeating failed commands, burning time or tokens, editing without progress, or rerunning unchanged failures.

Supported agent targets for the public POC:

- Claude Code
- Codex CLI
- OpenCode
- Cursor basic adapter
- Generic terminal command wrapper

Future targets include Gemini CLI, Aider, Roo, Cline, Kilo, Windsurf, and other coding-agent surfaces.

## POC Goal

The POC must prove one thing:

A developer can run an AI coding agent through OnPath, and OnPath detects when the agent is stuck.

Expected POC command:

```bash
onpath run -- claude
onpath run -- codex
onpath run -- opencode
```

Expected POC finding:

```text
OnPath: possible stuck loop detected
Repeated command:
pnpm test src/auth/session.test.ts
Repeated failure:
Expected status 401, received 200
Attempts: 4
Time spent: 8m 12s
Suggested recovery prompt:
Stop editing. Explain why this test still returns 200.
Identify the exact auth branch responsible before making another change.
```

## Public Repo Scope

The public repo should contain:

- CLI
- Local daemon
- Event schema
- SQLite event store
- Basic detector engine
- Generic terminal wrapper
- File watcher
- Claude Code adapter
- Codex CLI adapter
- OpenCode adapter
- Cursor basic adapter
- MCP server
- Local Markdown reports
- Opt-in sync payload preview and local queue boundary
- Local aggregate analytics over redacted sync queues
- Cloud API client contracts and local mock boundary
- Read-only IDE snapshot boundary
- Documentation and drift protection

The public version can detect:

- Repeated commands
- Repeated failed test output
- Repeated same error
- Repeated file edits
- No-progress sessions
- Time budget exceeded
- Local Markdown session reports

## Private or Paid Scope

The paid/pro repo should contain:

- Semantic loop detector
- Advanced recovery prompt generator
- Team policy engine
- Private detector packs
- Hosted dashboard sync
- Hosted organization analytics
- Hosted Cloud API
- Paid adapters and features
- Pro engine loader

Phase 6 planning keeps each advanced surface behind a dedicated follow-up phase before implementation:

- Semantic loop detector: [Phase 7](PHASE_7_SEMANTIC_DETECTOR.md)
- Team policy engine: [Phase 8](PHASE_8_TEAM_POLICY.md)
- Dashboard sync: [Phase 9](PHASE_9_DASHBOARD_SYNC.md)
- Organization analytics: [Phase 10](PHASE_10_ORGANIZATION_ANALYTICS.md)
- Cloud API: [Phase 11](PHASE_11_CLOUD_API.md)
- IDE extensions: [Phase 12](PHASE_12_IDE_EXTENSIONS.md)

The public product should be useful on its own. The paid product should be smarter, easier to operate across teams, and connected to private rule packs or cloud services.

Phase 7 implements the public semantic detector boundary and fixtures. The private semantic inference implementation remains paid/pro scope.

Phase 8 implements the public local policy engine. Hosted team policy distribution remains paid/pro scope.

Phase 9 implements the public local sync payload preview and queue boundary. Hosted dashboard storage and upload services remain paid/pro scope.

Phase 10 implements the public local aggregate analytics boundary over redacted sync queues. Hosted organization analytics dashboards, team trend storage, and admin exports remain paid/pro scope.

Phase 11 implements the public Cloud API client boundary and mocks. Hosted API services, entitlement backends, dashboard storage, and support backends remain paid/pro scope.

Phase 12 implements the public read-only IDE snapshot boundary. Packaged marketplace extensions, dashboard-connected editor views, and paid editor integrations remain paid/pro scope.

## Open-Core Token Reality

The official public CLI can require an access token for official distribution features. Because the public repo is open source, a fork can remove token checks. The project should not pretend otherwise.

Token gating should protect:

- Official binary usage
- Signed detector pack updates
- Cloud API
- Pro engine download
- Team dashboard
- Private rules
- Paid adapters and features
- Official support

Protected value should live in private services, signed packs, the pro engine, and official distribution channels.

## POC Non-Goals

Do not build these in the first POC:

- Full AI code reviewer
- Full PR review bot
- Full enterprise governance platform
- Full MCP security gateway
- Full dashboard
- Complex billing
- Hosted cloud sync
- Advanced semantic analysis
- Hosted team analytics
- Packaged IDE extension

## Primary Users

- Solo developers using coding agents locally.
- Engineering teams evaluating whether agent sessions are productive or stuck.
- Maintainers who need local reports after a long agent run.
- Future team admins who want policy controls and analytics.

## Product Principles

- Local-first: do not send session content to cloud by default.
- Narrow POC: detect stuck loops before expanding into governance.
- Explainable findings: every warning must show the repeated command, repeated output, attempts, and elapsed time.
- Low friction: `onpath run -- <agent>` should be enough to start.
- Honest open core: paid gates should map to real protected value.
