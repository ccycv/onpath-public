# CLI Specification

## Command Name

The public command should be:

```bash
onpath
```

If package naming conflicts exist, keep the npm package name separate from the installed binary name.

## POC Command

```bash
onpath run -- <agent-command> [args...]
```

Examples:

```bash
onpath run -- claude
onpath run -- codex
onpath run -- opencode
onpath run -- pnpm test
```

## Command Surface

| Command                          | Priority | Purpose                                                                                      |
| -------------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| `onpath run -- <command>`        | P0       | Run an agent or command under monitoring.                                                    |
| `onpath report [session-id]`     | P0       | Print or write a local session report from the event database.                               |
| `onpath recovery show`           | P0       | Print a local recovery prompt from a stored finding.                                         |
| `onpath recovery copy`           | P0       | Copy a local recovery prompt to the clipboard.                                               |
| `onpath recovery write`          | P0       | Write a local recovery prompt to a file.                                                     |
| `onpath status`                  | P1       | Show local source-build session, finding, database, and daemon runtime status.               |
| `onpath data list`               | P1       | List local sessions with hashed paths and command identifiers.                               |
| `onpath data export`             | P1       | Export one local session with strict redaction defaults.                                     |
| `onpath data delete`             | P1       | Delete one local session and record a local analytics exclusion marker.                      |
| `onpath config init`             | P1       | Create project config.                                                                       |
| `onpath config print`            | P1       | Print resolved config.                                                                       |
| `onpath daemon start`            | P1       | Start the project-scoped local daemon.                                                       |
| `onpath daemon status`           | P1       | Show project-scoped local daemon status.                                                     |
| `onpath daemon stop`             | P1       | Stop the project-scoped local daemon.                                                        |
| `onpath doctor`                  | P1       | Check runtime, native dependencies, DB, and permissions.                                     |
| `onpath install`                 | P1       | Friendly first-run alias for local AI-tool MCP setup.                                        |
| `onpath uninstall`               | P1       | Friendly cleanup alias for local AI-tool MCP setup.                                          |
| `onpath mcp install`             | P1       | Configure OnPath MCP in a local AI tool.                                                     |
| `onpath mcp uninstall`           | P1       | Remove OnPath MCP config from a local AI tool where supported.                               |
| `onpath support bundle`          | P1       | Write strict-redacted local diagnostics for support triage.                                  |
| `onpath support upload`          | P2       | Explicitly dry-run or upload support-bundle consent metadata for a redacted bundle.          |
| `onpath license login`           | P1       | Store official token locally.                                                                |
| `onpath license status`          | P1       | Show local token status without contacting a service.                                        |
| `onpath dashboard connect`       | P2       | Store explicit dashboard org/workspace connection metadata for later uploads.                |
| `onpath dashboard policy pull`   | P2       | Fetch hosted workspace policy and enroll it as the local team policy.                        |
| `onpath dashboard policy status` | P2       | Show local hosted-policy enrollment and enforcement status without contacting the network.   |
| `onpath dashboard session-hash`  | P2       | Hash a dashboard bearer token into a token-hash session manifest entry.                      |
| `onpath sync preview`            | P2       | Preview exact redacted sync payloads for an explicitly selected local session.               |
| `onpath sync enqueue`            | P2       | Queue exact redacted sync payloads locally without uploading.                                |
| `onpath sync upload`             | P2       | Explicitly dry-run or upload redacted sync payloads to a connected dashboard/cloud boundary. |
| `onpath analytics summarize`     | P2       | Summarize a local sync queue into aggregate privacy-thresholded analytics.                   |
| `onpath cloud status`            | P2       | Show local Cloud API readiness without contacting a service.                                 |
| `onpath ide snapshot`            | P2       | Emit a read-only local IDE snapshot for a session.                                           |

The root command supports `onpath --version` for support and release artifact verification.

## `run` Flags

| Flag                            | Default     | Purpose                                                                                           |
| ------------------------------- | ----------- | ------------------------------------------------------------------------------------------------- |
| `--threshold <n>`               | `4`         | Attempts before repeated command/failure warning.                                                 |
| `--time-budget <duration>`      | unset       | Warn after elapsed budget.                                                                        |
| `--watch-interval <duration>`   | unset       | Run live detector passes on a cadence while the child process is active.                          |
| `--mode <warn\|pause\|block>`   | `warn`      | Intervention behavior.                                                                            |
| `--report <path>`               | auto        | Markdown report destination.                                                                      |
| `--cwd <path>`                  | process cwd | Working directory for child process.                                                              |
| `--agent <name>`                | auto        | Adapter hint.                                                                                     |
| `--daemon <auto\|require\|off>` | `auto`      | Use a healthy project daemon, require it, or force inline local execution.                        |
| `--no-file-watch`               | false       | Disable file watcher.                                                                             |
| `--no-redact-paths`             | false       | Include raw local paths in local reports.                                                         |
| `--include-raw-local-data`      | false       | Include command text, failure excerpts, and recovery prompts in local reports and warning output. |
| `--policy <path>`               | unset       | Project policy JSON file.                                                                         |
| `--user-policy <path>`          | unset       | User local policy JSON file.                                                                      |
| `--team-policy <path>`          | unset       | Explicitly enrolled local team policy JSON file.                                                  |
| `--bypass-reason <text>`        | unset       | Reason recorded when a bypass policy requires one.                                                |
| `--no-interactive`              | false       | Disable pause prompts and continue non-interactively for CI/headless runs.                        |
| `--quiet`                       | false       | Suppress wrapped command output while keeping critical intervention notices visible.              |
| `--json`                        | false       | Emit machine-readable findings.                                                                   |

`--json` and `--quiet` suppress routine wrapped command output so machine-readable output is not mixed with child process logs. Human `--quiet` mode still prints critical `pause`/`block` notices and local recovery commands.

## Adapter Detection

`onpath run -- <command>` detects supported agent command shapes before launching the child process. Detection enriches session metadata only; execution still goes through the local terminal wrapper.

When a detector finding includes a recovery prompt, human warning output prints
local commands to show or copy that prompt, for example
`onpath recovery show --session <id> --finding <id>`. The prompt remains local;
hosted sync receives only redacted prompt metadata by default.

For live sessions, OnPath can emit a warning before the wrapped process exits
when repeated terminal output signatures or time-budget crossings are observed.
The live warning path uses the same local recovery commands and keeps
`remoteContacted: false`.

| Command Shape   | Adapter        |
| --------------- | -------------- |
| `claude`        | `claude-code`  |
| `codex`         | `codex-cli`    |
| `opencode`      | `opencode`     |
| `cursor-agent`  | `cursor-basic` |
| `agent`         | `cursor-basic` |
| unknown command | `generic`      |

`--agent <name>` can clarify detection. Known hints such as `claude`, `codex`, `opencode`, `cursor`, and `cursor-agent` resolve to their identified adapters. Unknown hints are preserved as an agent label while execution falls back to `generic`.

## Local Readiness Commands

These commands are local source-build diagnostics. They do not contact remote services. `onpath run` defaults to daemon `auto` mode: use the daemon when healthy, otherwise keep local inline execution. Use `--daemon require` when automation must prove daemon-backed execution.

```bash
onpath status
onpath status --active
onpath status --cwd <path> --json
onpath doctor
onpath doctor --cwd <path> --json
```

`status` inspects the selected `.onpath/events.sqlite` database when present and reports session counts, finding counts, latest session state, enrolled team policy status, and daemon health: running, stopped, stale, legacy marker, or unsupported. `status --active --json` adds privacy-safe active running session state with hashed cwd/command values and latest intervention lifecycle state.

`doctor` checks the local Node.js version, project directory, `.onpath` write access, SQLite initialization, PTY dependency availability, local-first source-build boundary, MCP server entrypoint, AI tool binary discovery, and latest local database status. PTY unavailability is a warning because the terminal wrapper can use direct process fallback.

`doctor --json` includes `runtimeMode`, `currentOnPathBinary`, `dataDirectory`, `mcpServer`, `toolBinaries`, and `database` fields so support and onboarding flows can explain missing tool binaries or missing local sessions without uploading data.

Flags:

| Flag           | Command            | Purpose                                                       |
| -------------- | ------------------ | ------------------------------------------------------------- |
| `--cwd <path>` | `status`, `doctor` | Project directory to inspect.                                 |
| `--db <path>`  | `status`           | Override local OnPath events SQLite database.                 |
| `--active`     | `status`           | Include active running session and latest intervention state. |
| `--json`       | `status`, `doctor` | Emit machine-readable output.                                 |

## Dashboard Policy Commands

Dashboard policy is a hosted control-plane convenience, but local enforcement remains local-first. `pull` is the only command that contacts the dashboard API; `status` reads only local files.

```bash
onpath dashboard policy pull --cwd .
onpath dashboard policy status --cwd .
onpath dashboard policy status --cwd . --json
```

`pull` reads the connected workspace policy, converts enabled hosted rules into `.onpath/team-policy.json`, and writes `.onpath/team-policy.enrollment.json` with the policy hash, rule count, workspace, origin, token hash, and pull timestamp. `onpath run` automatically applies `.onpath/team-policy.json` for that project unless an explicit `--team-policy` path is provided.

`status` reports whether a local team policy is active, whether it came from hosted dashboard enrollment or a local file, the policy hash, rule count, last pulled timestamp, workspace, origin, and `remoteContacted: false`.

## Tool Install Commands

`onpath install <tool>` is the friendly first-run command for configuring a local AI tool to launch OnPath's read-only MCP stdio server with workspace discovery. `onpath mcp install <tool>` is the explicit advanced form with the same behavior. `onpath uninstall <tool>` and `onpath mcp uninstall <tool>` remove the configured server entry where the host supports CLI cleanup, or remove only the named Cursor MCP JSON entry. These commands do not upload data, contact OnPath remote services, or require a token.

```bash
onpath install codex --workspace .
onpath install claude --workspace .
onpath install cursor --workspace .
onpath mcp install codex --workspace .
onpath mcp install claude --workspace .
onpath mcp install cursor --workspace .
onpath mcp install codex --workspace ~/Projects --name onpath-projects
onpath install codex --workspace . --print --json
onpath uninstall codex --workspace . --print --json
onpath mcp uninstall cursor --workspace . --scope project
```

Supported tools:

| Tool     | Install behavior                                                                            | Uninstall behavior                                                     |
| -------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `codex`  | Runs `codex mcp add <name> -- node <onpath-mcp-stdio> --workspace <path>`.                  | Runs `codex mcp remove <name>`.                                        |
| `claude` | Runs `claude mcp add --scope <scope> <name> -- node <onpath-mcp-stdio> --workspace <path>`. | Runs `claude mcp remove <name>`.                                       |
| `cursor` | Writes `.cursor/mcp.json` for project scope or `~/.cursor/mcp.json` for user scope.         | Removes only `mcpServers.<name>` from the selected Cursor config file. |

Flags:

| Flag                 | Command                                                | Purpose                                                                           |
| -------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `--workspace <path>` | `install`, `uninstall`, `mcp install`, `mcp uninstall` | Project or parent directory where OnPath should discover `.onpath/events.sqlite`. |
| `--name <name>`      | `install`, `uninstall`, `mcp install`, `mcp uninstall` | MCP server name. Defaults to `onpath`.                                            |
| `--scope <scope>`    | `install`, `uninstall`, `mcp install`, `mcp uninstall` | Tool config scope when supported: `local`, `project`, or `user`.                  |
| `--tool-bin <path>`  | `install`, `uninstall`, `mcp install`, `mcp uninstall` | Override the AI tool executable.                                                  |
| `--force`            | `install`, `mcp install`                               | Replace an existing MCP entry when supported.                                     |
| `--print`            | `install`, `uninstall`, `mcp install`, `mcp uninstall` | Print the action without changing tool config.                                    |
| `--json`             | `install`, `uninstall`, `mcp install`, `mcp uninstall` | Emit machine-readable result.                                                     |

Install dry-run JSON includes `remoteContacted: false`, `requiresToken: false`, `readOnly: true`, the exact tool command or Cursor config path, and the MCP server command with `--workspace <path>`.

Uninstall dry-run JSON includes `remoteContacted: false`, `requiresToken: false`, `mutatesToolConfig: true`, `serverReadOnly: true`, and the exact cleanup command or Cursor config path. Uninstall removes tool configuration only; it does not delete `.onpath/events.sqlite` or reports.

## Support Bundle Command

`onpath support bundle` writes strict-redacted diagnostics for support triage without requiring raw SQLite or terminal transcripts.

```bash
onpath support bundle --cwd . --redacted
onpath support bundle --cwd . --output onpath-support.json --redacted --json
```

The default bundle includes version/runtime metadata, local-only flags, doctor-equivalent checks, status/session/finding/report summaries, MCP setup dry-run metadata, and selected redacted report preview text.

The default bundle excludes `.onpath/events.sqlite`, raw terminal transcripts, raw command text, raw local paths, tokens, source snippets, and private repository URLs. The command verifies the generated text before writing and rejects private-looking paths or secrets.

`onpath support upload` is separate from bundle generation and requires
explicit consent. It validates a previously written strict-redacted support
bundle, derives a consent-bearing `support-bundle` payload with a hashed reason
and bundle hash, and uploads only dashboard-safe support summary metadata
through the dashboard support-bundle boundary
(`POST /api/dashboard/support-bundles`). The dashboard support metadata includes
the consent reason hash and support bundle id, never the raw reason or full
local diagnostics bundle. `--dry-run` validates the same payload without
contacting the network.

```bash
onpath support upload --bundle onpath-support.json --session <session-id> --reason "support case" --dry-run --json
onpath support upload --bundle onpath-support.json --session <session-id> --reason "support case"
```

Flags:

| Flag                  | Command                            | Purpose                                                              |
| --------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| `--cwd <path>`        | `support bundle`                   | Project directory to inspect.                                        |
| `--db <path>`         | `support bundle`                   | Override local OnPath events SQLite database.                        |
| `--output <path>`     | `support bundle`                   | Write JSON bundle to a selected path.                                |
| `--limit <n>`         | `support bundle`                   | Maximum recent sessions to summarize.                                |
| `--redacted`          | `support bundle`                   | Keep strict-redacted output. This is the production-support default. |
| `--bundle <path>`     | `support upload`                   | Strict-redacted support bundle JSON to validate before upload.       |
| `--session <id>`      | `support upload`                   | Session ID the support request concerns.                             |
| `--reason <text>`     | `support upload`                   | Explicit support consent reason; output stores/sends only a hash.    |
| `--connection <path>` | `support upload`                   | Override dashboard connection metadata file.                         |
| `--org <id>`          | `support upload`                   | Dashboard organization id when no connection file is used.           |
| `--workspace <id>`    | `support upload`                   | Dashboard workspace id when no connection file is used.              |
| `--origin <url>`      | `support upload`                   | HTTPS dashboard/cloud API origin.                                    |
| `--token <token>`     | `support upload`                   | Dashboard/cloud token. Output must never print the raw token.        |
| `--store <path>`      | `support upload`                   | Override local token store file path.                                |
| `--dry-run`           | `support upload`                   | Validate and print support upload metadata without network contact.  |
| `--json`              | `support bundle`, `support upload` | Emit machine-readable write or upload metadata.                      |

## Report Command

`onpath report` renders a local Markdown report from `.onpath/events.sqlite`. When no session ID is supplied, it uses the latest local session.

```bash
onpath report
onpath report <session-id>
onpath report <session-id> --output .onpath/reports/manual.md
```

Flags:

| Flag                       | Command  | Purpose                                                                           |
| -------------------------- | -------- | --------------------------------------------------------------------------------- |
| `--cwd <path>`             | `report` | Project directory to inspect.                                                     |
| `--db <path>`              | `report` | Override local OnPath events SQLite database.                                     |
| `--output <path>`          | `report` | Write Markdown report to a file instead of stdout.                                |
| `--no-redact-paths`        | `report` | Include raw local paths in rendered Markdown.                                     |
| `--include-raw-local-data` | `report` | Include command text, failure excerpts, and recovery prompts in the local report. |
| `--json`                   | `report` | Emit machine-readable result.                                                     |

Alpha report defaults are conservative: local paths are hashed, command text is replaced with command hashes, failure excerpts are hashed, recovery prompts are hashed, policy reasons are hashed, and token-like values are redacted. Raw local context is a deliberate local-only opt-in through `--include-raw-local-data`; raw paths additionally require `--no-redact-paths`.

## Recovery Commands

`onpath recovery` reads stored detector findings from the local
`.onpath/events.sqlite` database and makes the raw recovery prompt usable
without uploading it. These commands are local-only and report
`remoteContacted: false`.

```bash
onpath recovery show --latest
onpath recovery show --session <session-id> --finding <finding-id>
onpath recovery copy --latest
onpath recovery write --session <session-id> --output recovery.txt
```

Recovery prompts are framed for the detected adapter when possible:

- `codex-cli` prompts are framed for Codex.
- `claude-code` prompts are framed for Claude Code.
- Other adapters use a generic recovery frame.

`copy` uses platform clipboard tools: `pbcopy` on macOS, or `wl-copy`,
`xclip`, or `xsel` on Linux. If no clipboard tool is available, the command
fails clearly and suggests `onpath recovery show --latest`.

Flags:

| Flag              | Command                 | Purpose                                                         |
| ----------------- | ----------------------- | --------------------------------------------------------------- |
| `--cwd <path>`    | all `recovery` commands | Project directory to inspect.                                   |
| `--db <path>`     | all `recovery` commands | Override local OnPath events SQLite database.                   |
| `--session <id>`  | all `recovery` commands | Session to inspect. Defaults to the latest prompt-bearing run.  |
| `--finding <id>`  | all `recovery` commands | Finding to inspect. Defaults to the latest prompt in a session. |
| `--latest`        | all `recovery` commands | Use the latest session with a recovery prompt.                  |
| `--output <path>` | `recovery write`        | Write the local recovery prompt to this path.                   |
| `--json`          | all `recovery` commands | Emit machine-readable result including the local-only prompt.   |

Privacy boundary:

- Recovery command output may include raw recovery prompt text because the user
  explicitly requested a local prompt.
- Sync, dashboard payloads, support bundles, and default reports still hash or
  omit raw recovery prompt text unless a future explicit export flow is added.

## Data Lifecycle Commands

`onpath data` lets users inspect, export, and delete local session data without editing SQLite directly.

```bash
onpath data list --cwd <project>
onpath data export --db .onpath/events.sqlite --session <session-id> --output session-export.json
onpath data delete --db .onpath/events.sqlite --session <session-id>
```

Defaults:

- `data list` returns session IDs, status, timestamps, adapter labels, counts, cwd hashes, command hashes, and a database path hash.
- `data export` uses strict redaction by default and does not include raw cwd, command text, terminal text, report paths, recovery prompts, or failure excerpts.
- `data delete` removes the session, events, findings, and report rows from the local database. It best-effort deletes report files only when the report path was stored in non-redacted form.
- `data delete` writes `.onpath/deleted-sessions.json`; `analytics summarize --deleted-sessions <path>` uses that marker to exclude already-deleted sessions from queued analytics summaries.

Flags:

| Flag              | Command                                   | Purpose                                       |
| ----------------- | ----------------------------------------- | --------------------------------------------- |
| `--cwd <path>`    | `data list`, `data export`, `data delete` | Project directory to inspect.                 |
| `--db <path>`     | `data list`, `data export`, `data delete` | Override local OnPath events SQLite database. |
| `--session <id>`  | `data export`, `data delete`              | Session to export or delete.                  |
| `--output <path>` | `data export`                             | Write redacted JSON export to a file.         |
| `--limit <n>`     | `data list`                               | Maximum sessions to list.                     |
| `--json`          | all `data` commands                       | Emit machine-readable output.                 |

## Config Commands

Public source builds use JSON project config first:

```bash
onpath config init
onpath config init --path onpath.config.json --force
onpath config print
onpath config print --json
```

The initial config shape is:

```json
{
  "schemaVersion": 1,
  "threshold": 4,
  "mode": "warn",
  "fileWatch": true,
  "redactPaths": true
}
```

`config print` merges a valid local file with built-in defaults. Cloud-managed config is not used by public source builds.

Flags:

| Flag            | Command                       | Purpose                       |
| --------------- | ----------------------------- | ----------------------------- |
| `--cwd <path>`  | `config init`, `config print` | Project directory.            |
| `--path <path>` | `config init`, `config print` | Config file path.             |
| `--force`       | `config init`                 | Overwrite an existing config. |
| `--json`        | `config init`, `config print` | Emit machine-readable output. |

## Daemon Commands

The current macOS/Linux public build runs a project-scoped local daemon. It uses `.onpath/daemon-state.json` plus `.onpath/daemon.sock`, owns daemon-backed session execution, writes heartbeat state, records events, runs file watching and detectors, and generates reports. It never contacts remote services automatically. Dashboard upload remains an explicit CLI action.

```bash
onpath daemon start
onpath daemon status
onpath daemon stop
onpath daemon start --foreground
```

Flags:

| Flag           | Command                                        | Purpose                       |
| -------------- | ---------------------------------------------- | ----------------------------- |
| `--cwd <path>` | `daemon start`, `daemon status`, `daemon stop` | Project directory.            |
| `--foreground` | `daemon start`                                 | Run daemon in the foreground. |
| `--json`       | `daemon start`, `daemon status`, `daemon stop` | Emit machine-readable output. |

Windows daemon support is postponed and must not be advertised as production-supported until equivalent validation exists.

## License Commands

Source builds do not require a license token for local monitoring.

```bash
onpath license login --token <token>
onpath license status
```

Flags:

| Flag              | Command                           | Purpose                         |
| ----------------- | --------------------------------- | ------------------------------- |
| `--token <token>` | `license login`                   | Token to store locally.         |
| `--store <path>`  | `license login`, `license status` | Override local token file path. |
| `--json`          | `license login`, `license status` | Emit machine-readable status.   |

License status output must not print raw tokens. Public source-build commands do not contact an entitlement service.

## Sync Commands

Phase 9/18 sync commands are explicit, local-first, and opt-in. `onpath run` never uploads or queues sync payloads by default.

```bash
onpath sync preview --db .onpath/events.sqlite --session <session-id>
onpath sync enqueue --db .onpath/events.sqlite --session <session-id> --queue .onpath/sync
onpath dashboard connect --org <org-id> --workspace <workspace-id>
onpath dashboard session-hash --token <token> --subject usr_viewer --org <org-id> --workspace <workspace-id> --role viewer --json
onpath sync upload --db .onpath/events.sqlite --session <session-id> --dry-run --json
onpath sync upload --queue .onpath/sync --max-batch-size 10
```

`dashboard connect` stores dashboard connection metadata with org id, workspace id, API origin, token path, and token hash. The connection file does not store a raw token. If `--token` is supplied, the token is stored through the existing local license-token store.

`dashboard session-hash` is an operator helper for the production token-hash session manifest. It prints a `tokenHash` and membership entry from a raw token without storing the token, printing the token, or contacting a remote service.

`sync upload` is always explicit. It can upload a single session from `--db`/`--session` or flush queued payloads from `--queue`. `--dry-run` performs the same redacted payload validation and prints the upload payload without contacting the network. Actual upload uses the cloud-client dashboard ingest boundary (`POST /api/dashboard/ingest`), records local `sync.completed` audit events for session uploads, and retains failed queued uploads with retry metadata.

Flags:

| Flag                   | Command                                                                                      | Purpose                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `--org <id>`           | `dashboard connect`, `dashboard session-hash`, `sync upload`                                 | Dashboard organization id.                                                          |
| `--workspace <id>`     | `dashboard connect`, `dashboard session-hash`, `sync upload`                                 | Dashboard workspace id.                                                             |
| `--origin <url>`       | `dashboard connect`, `sync upload`                                                           | HTTPS dashboard/cloud API origin.                                                   |
| `--token <token>`      | `dashboard connect`, `dashboard session-hash`, `sync upload`                                 | Dashboard/cloud token. Output must never print the raw token.                       |
| `--subject <id>`       | `dashboard session-hash`                                                                     | Subject/user id for the production session manifest entry.                          |
| `--role <role>`        | `dashboard session-hash`                                                                     | Manifest role: `owner`, `admin`, `member`, `viewer`, or `support`.                  |
| `--store <path>`       | `dashboard connect`, `sync upload`                                                           | Override local token store file path.                                               |
| `--connection <path>`  | `dashboard connect`, `sync upload`                                                           | Override dashboard connection metadata file.                                        |
| `--db <path>`          | `sync preview`, `sync enqueue`, `sync upload`                                                | Local OnPath events SQLite database.                                                |
| `--session <id>`       | `sync preview`, `sync enqueue`, `sync upload`                                                | Session ID to convert into redacted summary payloads.                               |
| `--queue <path>`       | `sync enqueue`, `sync upload`                                                                | Local queue file or directory.                                                      |
| `--dry-run`            | `sync upload`                                                                                | Validate and print upload payloads without network contact.                         |
| `--max-batch-size <n>` | `sync upload`                                                                                | Limit queued payloads attempted in one upload flush.                                |
| `--json`               | `dashboard connect`, `dashboard session-hash`, `sync preview`, `sync enqueue`, `sync upload` | Emit machine-readable connection, manifest entry, payload, queue, or upload result. |

`sync preview` prints the same payload objects that `sync enqueue` stores and `sync upload --dry-run` validates. `sync enqueue` writes a local queue and records `sync.queued` audit events; it does not contact a remote service.

## Analytics Commands

Phase 10 analytics commands are local and aggregate-only in public source builds. They read redacted Phase 9 sync queue payloads and do not upload anything.

```bash
onpath analytics summarize --queue .onpath/sync
onpath analytics summarize --queue .onpath/sync --privacy-threshold 3 --json
```

Flags:

| Flag                       | Command               | Purpose                                                           |
| -------------------------- | --------------------- | ----------------------------------------------------------------- |
| `--queue <path>`           | `analytics summarize` | Local sync queue file or directory to summarize.                  |
| `--privacy-threshold <n>`  | `analytics summarize` | Minimum sample size before metric values are shown.               |
| `--retention-days <n>`     | `analytics summarize` | Exclude queued payloads older than the selected retention window. |
| `--delete-session <id...>` | `analytics summarize` | Exclude selected session IDs from aggregate output.               |
| `--json`                   | `analytics summarize` | Emit machine-readable analytics.                                  |

Analytics output includes aggregate counts for sessions monitored, findings by detector and severity, repeated command families by command hash, policy actions, and stuck-loop rate. It must not include raw command text, raw terminal excerpts, or raw file paths.

## Cloud Commands

Phase 11 cloud commands expose source-build readiness only. They do not make live API calls by default and are not part of `onpath run`.

```bash
onpath cloud status
onpath cloud status --store <license-json> --json
```

Flags:

| Flag             | Command        | Purpose                               |
| ---------------- | -------------- | ------------------------------------- |
| `--store <path>` | `cloud status` | Override local token store file path. |
| `--json`         | `cloud status` | Emit machine-readable cloud status.   |

`cloud status` reports local token state, disabled/offline cloud status, and whether local monitoring requires cloud. It must not print raw tokens.

## IDE Commands

Phase 12 IDE commands expose local read-only snapshots. They do not launch commands, write to PTY, mutate policy, or upload findings.

```bash
onpath ide snapshot --db .onpath/events.sqlite --session <session-id>
onpath ide snapshot --db .onpath/events.sqlite --session <session-id> --report-text --json
```

Flags:

| Flag                  | Command        | Purpose                                          |
| --------------------- | -------------- | ------------------------------------------------ |
| `--db <path>`         | `ide snapshot` | Local OnPath events SQLite database.             |
| `--session <id>`      | `ide snapshot` | Session ID to read.                              |
| `--report-text`       | `ide snapshot` | Include local report Markdown text when present. |
| `--local-report-path` | `ide snapshot` | Include local report file paths explicitly.      |
| `--json`              | `ide snapshot` | Emit machine-readable snapshot.                  |

Snapshots are offline, read-only, and include a prohibited capability manifest for PTY write, shell execution, remote execution, default upload, and policy mutation.

## POC Warning Contract

A warning must include:

- Finding type.
- Repeated command.
- Repeated failure signature.
- Attempts.
- Elapsed time.
- Evidence event IDs.
- Suggested recovery prompt.
- Policy decision summary when a warn, pause, or block policy action is selected.

## Policy Commands and Flags

Phase 8 policy evaluation is local and file-based. There is no team service lookup in the public source build.

Policy precedence:

1. `--mode <warn|pause|block>`
2. `--policy <path>`
3. `--user-policy <path>`
4. `--team-policy <path>`
5. built-in default warning

Policy decisions are recorded as local `policy.decision` events and rendered in Markdown reports.

## Exit Codes

| Code | Meaning                                                                  |
| ---- | ------------------------------------------------------------------------ |
| `0`  | Child command exited successfully and no blocking OnPath error occurred. |
| `1`  | Child command failed.                                                    |
| `2`  | OnPath configuration or argument error.                                  |
| `3`  | OnPath runtime error.                                                    |
| `4`  | OnPath blocked next action by policy.                                    |
| `5`  | User stopped a paused OnPath intervention.                               |

The POC should preserve the child process exit code unless OnPath itself blocks or fails before launch.
When a live detector finding selects policy action `block`, OnPath terminates the
wrapped process and records session exit code `4`.
When an interactive pause prompt receives the stop action, OnPath terminates the
wrapped process and records session exit code `5`.

## Output Rules

- Human warnings go to stderr.
- Child process output should remain faithful to the terminal session.
- JSON mode should emit structured findings without ANSI decoration.
- Reports should be written even if the child command fails.
- Semantic findings in reports should include explanation, inference mode, remote-contact status, and deterministic support IDs when present.

## Recovery Prompt Shape

```text
Stop editing. Explain why this test still returns <actual>.
Identify the exact branch or condition responsible before making another change.
```

The recovery prompt should be deterministic in the public POC.
