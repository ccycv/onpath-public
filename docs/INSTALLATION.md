# Installation

## Source Build

Source builds are the public development path and do not require a license token.

```bash
pnpm install --frozen-lockfile
pnpm build
node packages/cli/dist/index.js --help
```

Run a monitored command:

```bash
node packages/cli/dist/index.js run -- <agent-command>
```

Install local MCP access into an AI tool for the current project:

```bash
node packages/cli/dist/index.js install codex --workspace .
node packages/cli/dist/index.js install claude --workspace .
node packages/cli/dist/index.js install cursor --workspace .
```

The installed MCP server uses workspace discovery instead of a hardcoded SQLite path. After a monitored run creates `.onpath/events.sqlite`, the AI tool can ask OnPath for discovered projects, latest sessions, findings, reports, and recovery prompts.

See [AI Tool Setup](TOOL_SETUP.md) for Codex, Claude, and Cursor dry-runs, rollback, and useful prompts.

Run the local POC demo:

```bash
pnpm run demo:phase3
```

## Release Artifact

Phase 5 adds local release artifact packaging:

```bash
pnpm run release:package
pnpm run release:verify
```

The package directory is written under `.release/`, and archive artifacts are written under `artifacts/release/`.

The package includes `bin/onpath` for the CLI and `bin/onpath-mcp` for the local read-only MCP stdio server. Release packaging prunes first-party source directories, test build output, TypeScript build info, declaration maps, and package `tsconfig.json` files from top-level packages and nested pnpm workspace dependency copies; `artifacts/release/file-list.txt` records the reviewed package inventory, and `artifacts/release/*.tar.gz.sha256` records the archive checksum.

## Hosted Script Installer

The production onboarding path for macOS/Linux is the hosted script installer:

```bash
curl -fsSL https://agent.onpath.run/install.sh | sh
```

Homebrew is postponed. Do not show `brew install onpath` as a working path until a tap/formula has been published and validated.

From an extracted release package, the user-facing setup command is:

```bash
bin/onpath install codex --workspace /path/to/project
```

Preview setup without changing tool config:

```bash
bin/onpath install codex --workspace /path/to/project --print --json
```

Artifact naming convention:

```text
onpath-<version>-<platform>-<arch>
onpath-<version>-<platform>-<arch>.tar.gz
```

Supported archive-first RC targets:

- `darwin-arm64`
- `linux-x64`

Future or postponed target names:

- `darwin-x64`
- `linux-arm64`
- `win32-x64`

Do not list Windows as production-supported until Windows x64 validation evidence exists.

## Native Dependencies

OnPath currently depends on native packages for:

- SQLite persistence through `better-sqlite3`
- PTY support through the configured `node-pty` package

If PTY support is unavailable, OnPath should fall back to direct child process execution with reduced terminal fidelity. If SQLite cannot initialize, release verification should fail rather than silently publishing a broken artifact.

## License Token

Source builds can run local monitoring and tests without a token. Official distribution features may use:

```bash
onpath license login --token <token>
onpath license status
```

Token status commands are local and do not contact an entitlement service in the public source build.
