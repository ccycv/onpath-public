# AI Tool Setup

## Purpose

Use this guide to connect OnPath's local read-only MCP server to a local AI tool. These commands do not upload data, do not contact OnPath services, and do not require a token.

Run a monitored command first if you want the AI tool to have local session data to inspect:

```bash
bin/onpath run -- <agent-or-test-command>
bin/onpath status --cwd . --json
bin/onpath report --cwd .
```

For source builds, replace `bin/onpath` with `node packages/cli/dist/index.js`.

## Check Readiness

```bash
bin/onpath doctor --cwd . --json
```

Useful fields:

- `runtimeMode`: `release-artifact` or `source-build`.
- `currentOnPathBinary`: the binary used for the current command.
- `mcpServer`: local MCP stdio entrypoint and launch command.
- `toolBinaries`: detected `codex`, `claude`, and `cursor-agent` binaries.
- `database`: whether `.onpath/events.sqlite` exists and which session is latest.

If a tool binary is missing, install the tool or pass `--tool-bin <path>` to the install command.

## Codex

Preview:

```bash
bin/onpath install codex --workspace . --print --json
```

Install:

```bash
bin/onpath install codex --workspace .
```

If Codex is installed outside `PATH`:

```bash
bin/onpath install codex --workspace . --tool-bin /path/to/codex
```

Verify with Codex:

```bash
codex mcp get onpath
```

Useful prompt:

```text
Use OnPath to discover projects and summarize the latest local session.
```

Rollback:

```bash
bin/onpath uninstall codex --workspace .
```

Preview the rollback first:

```bash
bin/onpath uninstall codex --workspace . --print --json
```

## Claude

Preview:

```bash
bin/onpath install claude --workspace . --print --json
```

Install:

```bash
bin/onpath install claude --workspace .
```

Set a scope explicitly:

```bash
bin/onpath install claude --workspace . --scope local
```

If Claude is installed outside `PATH`:

```bash
bin/onpath install claude --workspace . --tool-bin /path/to/claude
```

Verify with Claude:

```bash
claude mcp get onpath
```

Useful prompt:

```text
Use OnPath to list findings for this workspace and show the recovery prompt.
```

Rollback:

```bash
bin/onpath uninstall claude --workspace .
```

Preview the rollback first:

```bash
bin/onpath uninstall claude --workspace . --print --json
```

## Cursor

Preview:

```bash
bin/onpath install cursor --workspace . --print --json
```

Install project-local config:

```bash
bin/onpath install cursor --workspace . --scope project
```

This writes `.cursor/mcp.json` with a deterministic `mcpServers.onpath` entry.

Install user-level config:

```bash
bin/onpath install cursor --workspace . --scope user
```

This writes `~/.cursor/mcp.json`.

Useful prompt:

```text
Use OnPath to read the latest report and tell me the next verification step.
```

Rollback:

```bash
bin/onpath uninstall cursor --workspace . --scope project
```

This removes only the `mcpServers.onpath` entry from `.cursor/mcp.json` and leaves other MCP servers in place.

Preview the rollback first:

```bash
bin/onpath uninstall cursor --workspace . --scope project --print --json
```

## Troubleshooting

- Missing database: run `bin/onpath run -- <command>` before asking the AI tool to inspect OnPath.
- Wrong workspace: reinstall with `--workspace <project-or-parent-directory>`.
- Existing server name: pass `--name <name>` or rerun with `--force` for tools that support replacement.
- Missing tool binary: rerun with `--tool-bin <path>`.
- Need review before mutation: always add `--print --json`; OnPath will show the exact command or config path.
- Need cleanup: use `bin/onpath uninstall <tool> --workspace . --print --json` before removing a tool entry.
- Stdio noise: launch `bin/onpath-mcp --workspace .` manually only for debugging; AI tools should use the installed MCP config.
