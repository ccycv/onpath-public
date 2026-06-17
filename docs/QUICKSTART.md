# Quickstart

## Install From Source

```bash
pnpm install --frozen-lockfile
pnpm build
```

Check local readiness:

```bash
node packages/cli/dist/index.js --version
node packages/cli/dist/index.js doctor --json
```

From an extracted release artifact, use `bin/onpath` instead of `node packages/cli/dist/index.js`.

## Run A Monitored Command

From a project directory:

```bash
node /path/to/onpath/packages/cli/dist/index.js run -- pnpm test
```

OnPath stores local session data in `.onpath/events.sqlite` and writes reports under `.onpath/reports/`.

## Inspect Results

```bash
node /path/to/onpath/packages/cli/dist/index.js status
node /path/to/onpath/packages/cli/dist/index.js report
node /path/to/onpath/packages/cli/dist/index.js recovery show --latest
node /path/to/onpath/packages/cli/dist/index.js recovery copy --latest
node /path/to/onpath/packages/cli/dist/index.js data list
```

Export or delete a session:

```bash
node /path/to/onpath/packages/cli/dist/index.js data export --session <session-id> --output onpath-export.json
node /path/to/onpath/packages/cli/dist/index.js data delete --session <session-id>
```

Create a support-safe diagnostics bundle:

```bash
node /path/to/onpath/packages/cli/dist/index.js support bundle --cwd . --redacted
```

The support bundle is strict-redacted by default. It does not include the local SQLite database, raw terminal transcripts, raw command text, raw local paths, tokens, or source snippets.

## Adapter Examples

```bash
onpath run -- claude
onpath run -- codex
onpath run -- opencode
onpath run -- cursor-agent
onpath run -- pnpm test
```

Adapter detection adds metadata only. Execution still runs locally through the monitored child process.

## Install MCP Into An AI Tool

Install OnPath MCP into an AI tool for the current project:

```bash
bin/onpath install codex --workspace .
bin/onpath install claude --workspace .
bin/onpath install cursor --workspace .
```

Preview the exact local change first:

```bash
bin/onpath install codex --workspace . --print --json
```

Advanced MCP configuration remains available:

```bash
bin/onpath mcp install codex --workspace . --name onpath-projects --print
```

Detailed setup and rollback steps are in [AI Tool Setup](TOOL_SETUP.md).

After that, ask the tool to use OnPath to inspect the latest local session.

Remove the tool integration:

```bash
bin/onpath uninstall codex --workspace .
bin/onpath uninstall claude --workspace .
bin/onpath uninstall cursor --workspace .
```

Useful prompts:

```text
Use OnPath to discover projects and summarize the latest local session.
Use OnPath to list findings for this workspace and show the recovery prompt.
Use OnPath to read the latest report and tell me the next verification step.
```

Manual MCP launch is also available:

```bash
bin/onpath-mcp --workspace .
```

The MCP server discovers `.onpath/events.sqlite` under configured workspaces. It is local, offline, read-only, and cannot execute shell commands.

## Troubleshooting

- Native install failure: rerun `pnpm install --frozen-lockfile` and check `better-sqlite3` and PTY install logs.
- PTY unavailable: `onpath doctor` reports a warning; monitored commands can still use direct process fallback.
- Missing database: run a monitored command first or pass `--workspace <project>` or `--db <path>` to MCP commands.
- SQLite locked: stop concurrent writers and rerun the command. Release verification fails rather than publishing a broken artifact.
- Report location: use `onpath status --json` to find the latest session, then `onpath report <session-id>`.
- Recovery prompt: use `onpath recovery show --latest` to print the newest local prompt, or `onpath recovery copy --latest` to copy it locally. Raw recovery prompts are not uploaded by default.
- Policy block exit code: `onpath run` exits `4` when a block policy is selected.
- Daemon state: `onpath daemon start` launches a project-scoped local daemon on macOS/Linux; use `onpath daemon status --json` to inspect pid, heartbeat, socket, and ownership.
