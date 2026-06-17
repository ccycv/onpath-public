# Security Runbook

## Security Principles

- Local-first by default.
- No cloud upload without explicit user action.
- Redact secrets before persistence.
- Do not expose PTY controls remotely.
- Keep token handling separate from detector logic.

## Local Data

The event store may contain sensitive terminal output, file paths, commands, and failure excerpts.

Implementation must:

- Redact common tokens, API keys, and credentials.
- Redact local paths in reports by default; raw paths require `--no-redact-paths`.
- Hide command text, failure excerpts, and recovery prompts in reports and warnings by default; raw local context requires `--include-raw-local-data`.
- Store data in a user-controlled location.
- Provide `onpath data list`, `onpath data export`, and `onpath data delete` for local lifecycle control.

## PTY Risk

The terminal wrapper launches child processes with the parent process permission level. Treat the wrapper as a local tool only.

Do not:

- Expose PTY write controls through HTTP.
- Expose PTY write controls through MCP.
- Run agent commands with elevated privileges.
- Hide the command that will be executed.

## MCP Risk

MCP server should be local-only for the POC.

Initial MCP tools must be read-heavy. Any mutation must be logged and explicit.

Current public MCP tools are read-only and local/offline. They must continue to hash or omit local cwd, command text, and report paths by default.

## IDE Extension Risk

IDE extension surfaces should read local reports and event-store data only. They must not expose PTY write, shell execution, remote execution, default upload, or policy mutation capabilities.

Default editor snapshots should hash local cwd, command, and report paths. Raw report paths or report text require explicit local opt-in.

## License Token Risk

- Store official tokens using an OS keychain when available.
- Do not store tokens in project config.
- Do not print tokens in logs.
- Do not block source-build tests on remote token calls.
- Do not print raw tokens from `onpath license status`.
- Do not print raw tokens from `onpath cloud status`.
- Send cloud tokens only to explicitly allow-listed HTTPS origins.
- Keep detector pack signature verification fail-closed.
- Keep missing pro engine status non-fatal for public local monitoring.

## Dependency Risk

Native packages such as `node-pty` and `better-sqlite3` should be monitored for compatibility and security updates.

## Security Review Triggers

Run a focused security review when:

- Adding remote APIs.
- Adding cloud sync.
- Adding MCP mutation tools.
- Adding pro engine loading.
- Changing token storage.
- Changing detector pack signature verification.
- Changing pro engine loading.
- Changing redaction logic.

## Phase 6 Follow-Up Gates

Before implementing any later expansion stream, review [Phase 6 Security and Privacy Review](../PHASE_6_SECURITY_PRIVACY_REVIEW.md).

Additional triggers:

- Adding semantic inference.
- Adding policy evaluation or team-managed policy.
- Adding sync payload queues.
- Adding aggregate analytics.
- Adding cloud clients or API endpoints.
- Adding IDE extension communication.
