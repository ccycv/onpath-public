# Development Runbook

## Current State

The repository contains documentation, validation scripts, the TypeScript workspace scaffold, the Phase 2 local POC core, the Phase 3 stuck-loop demonstration fixture, the Phase 4 identified adapter package, the Phase 5 distribution/open-core boundaries, the Phase 6 later-expansion planning set, and Phase 7-12 public boundaries for semantic detection, local policy, opt-in sync, local analytics, Cloud API client contracts, read-only IDE snapshots, and local read-only MCP access. `onpath run -- <command>` is implemented through the CLI package.

## Recommended Prerequisites

- Node.js 24 LTS.
- pnpm.
- Native build tools for `node-pty` and `better-sqlite3`.
- SQLite tooling for debugging local databases.

## First Scaffold Steps

The initial scaffold is complete. The original bootstrap shape was:

```bash
git init
pnpm install
```

The scaffold includes:

- `pnpm-workspace.yaml`
- `tsconfig.json`
- ESLint and Prettier config
- Vitest config
- Initial packages from [Architecture](../ARCHITECTURE.md)
- CI under `.github/workflows/ci.yml`

The Phase 2 core adds:

- `packages/file-watcher`
- `packages/reporter`
- Zod event schemas
- SQLite event store
- terminal wrapper
- deterministic detectors
- Markdown reports

The Phase 3 demo adds:

- `examples/stuck-loop-fixture`
- `scripts/run-phase-3-demo.mjs`
- `pnpm run demo:phase3`
- review artifacts under `artifacts/phase-3/`

The Phase 4 adapter expansion adds:

- `packages/adapters`
- identified detection for `claude`, `codex`, `opencode`, `cursor-agent`, and `agent`
- automatic adapter metadata on monitored sessions
- `--agent <name>` hint resolution

The Phase 5 distribution and open-core work adds:

- `packages/license-client`
- `packages/detector-pack`
- `packages/pro-loader`
- `scripts/package-release.mjs`
- `scripts/verify-release.mjs`
- `pnpm run release:package`
- `pnpm run release:verify`

The Phase 6 later-expansion planning adds:

- dedicated Phase 7-12 follow-up plans
- policy, sync/analytics, cloud API, and IDE extension specs
- semantic detector boundary updates
- cross-cutting security and privacy gates

The Phase 7 semantic detector boundary adds:

- semantic detector public contracts in `packages/detectors`
- default-disabled semantic inference configuration
- mockable semantic inference client boundary
- public semantic evaluation fixtures under `examples/semantic-loop-fixtures`
- semantic finding rendering in `packages/reporter`

The Phase 8 team policy engine adds:

- `packages/policy-engine`
- local JSON policy validation and evaluation
- `policy.decision` audit events
- `--policy`, `--user-policy`, `--team-policy`, and `--bypass-reason` CLI flags
- policy decision rendering in Markdown reports

The Phase 9 dashboard sync boundary adds:

- `packages/sync-client`
- redacted sync payload schemas and event-to-summary conversion
- `onpath sync preview` for exact payload inspection
- `onpath sync enqueue` for local queueing without upload
- `sync.queued` and `sync.completed` audit event validation
- mock retry/backoff queue tests

The Phase 10 organization analytics boundary adds:

- `packages/analytics`
- local aggregate summaries over redacted Phase 9 sync queue payloads
- privacy threshold suppression, retention filtering, and selected session deletion filtering
- `onpath analytics summarize` for human and JSON output
- tests proving aggregate summaries exclude raw command text, raw terminal snippets, and raw file paths

The Phase 11 Cloud API boundary adds:

- `packages/cloud-client`
- endpoint contracts for entitlements, detector packs, pro engine metadata, sync summaries, and support bundles
- disabled/offline source-build client behavior
- local mock transport fixtures
- `onpath cloud status` without remote service contact
- release verification against hosted cloud implementation paths

The Phase 12 IDE extension boundary adds:

- `packages/ide-extension`
- read-only IDE snapshot schemas for local editor integrations
- read-only SQLite session loading without event-store initialization or mutation
- optional report text and local report path inclusion
- path and command hashing/sanitization for default snapshots
- `onpath ide snapshot` without PTY, shell, upload, or policy mutation controls

The MCP server boundary adds:

- `packages/mcp-server`
- local read-only MCP tool, resource, and prompt descriptors
- an SDK-backed stdio server entrypoint at `packages/mcp-server/src/stdio.ts`
- the packaged `onpath-mcp --workspace <project>` bin
- read-only handlers for current session, findings, reports, and recovery prompts
- deterministic recovery and session summary prompts
- prohibited capability manifests for PTY write, shell execution, remote execution, default upload, policy mutation, and finding acknowledgement

## Workspace Scripts

```json
{
  "scripts": {
    "build": "tsc -b --pretty false",
    "typecheck": "tsc -b --pretty false",
    "lint": "eslint .",
    "test": "vitest run",
    "acceptance:local": "node scripts/run-local-acceptance.mjs",
    "demo:phase3": "node scripts/run-phase-3-demo.mjs",
    "release:package": "node scripts/package-release.mjs",
    "release:verify": "node scripts/verify-release.mjs",
    "docs:check": "npm run docs:links && npm run docs:drift"
  }
}
```

Turborepo can be added after package scripts exist. Until then, direct package scripts are fine.

## Development Loop

1. Update the relevant spec before or during implementation.
2. Implement the smallest useful package boundary.
3. Add unit tests for schema/detector behavior.
4. Add integration tests for CLI/event store behavior.
5. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `npm run docs:check`.
6. Refresh drift baseline only after docs are reviewed.

## Starting a Later Expansion Stream

Before implementing Phase 7 or later:

1. Read the dedicated phase plan.
2. Read [Phase 6 Security and Privacy Review](../PHASE_6_SECURITY_PRIVACY_REVIEW.md).
3. Confirm whether the stream is public, paid, private, or mixed.
4. Add fixtures or mocks before wiring live services.
5. Preserve `pnpm run demo:phase3` as the public regression baseline.

For Phase 7 specifically, do not wire semantic inference into `runDetectors`; public deterministic detectors must stay independent.

For Phase 8 specifically, keep policy evaluation local and deterministic. Do not add team policy service calls or shell-executing policy actions in public source.

For Phase 9 specifically, keep sync explicit and local in public source. Do not add background upload, automatic queue flushing, or raw transcript/path upload.

For Phase 10 specifically, keep analytics local and aggregate-only in public source. Consume redacted sync queue payloads, apply privacy thresholds, and do not add hosted dashboard storage or individual ranking metrics.

For Phase 11 specifically, keep Cloud API behavior behind explicit clients and local mocks. Do not make `onpath run` call cloud services, and do not ship hosted API implementation code in public packages.

For Phase 12 specifically, keep IDE behavior read-only and offline-capable. Do not add PTY write, shell execution, remote execution, default upload, or policy mutation capabilities to editor-facing surfaces.

## Running the Local POC

```bash
pnpm build
node packages/cli/dist/index.js run -- <command>
```

Session data is stored under `.onpath/` in the selected working directory. This local data directory is ignored by git.

Known agent command shapes are identified automatically:

```bash
onpath run -- claude
onpath run -- codex
onpath run -- opencode
onpath run -- cursor-agent
onpath run -- agent
```

Unknown commands continue to use the generic wrapper. Use `--agent <name>` to clarify a supported adapter or preserve a custom agent label.

## Previewing Sync Payloads

After a monitored session, inspect redacted sync payloads explicitly:

```bash
node packages/cli/dist/index.js sync preview --db .onpath/events.sqlite --session <session-id>
```

Queue the same payload objects locally without uploading:

```bash
node packages/cli/dist/index.js sync enqueue --db .onpath/events.sqlite --session <session-id> --queue .onpath/sync
```

## Checking Cloud Readiness

Inspect source-build Cloud API status without remote contact:

```bash
node packages/cli/dist/index.js cloud status
```

## Reading IDE Snapshots

Inspect local findings for an editor integration without remote contact or execution control:

```bash
node packages/cli/dist/index.js ide snapshot --db .onpath/events.sqlite --session <session-id>
```

## Running the Phase 3 Demo

```bash
pnpm run demo:phase3
```

The demo builds the workspace, runs the deterministic stuck-loop fixture through `onpath run --`, verifies detector/report/database evidence, and writes artifacts under `artifacts/phase-3/`.

## Running Local Acceptance

```bash
pnpm run acceptance:local
```

The local acceptance script builds the workspace, runs deterministic monitored sessions, inspects SQLite, verifies reports, policy, sync, analytics, IDE, MCP, and release packaging, and writes artifacts under `artifacts/local-acceptance/`.

## Running Release Packaging

```bash
pnpm run release:package
pnpm run release:verify
```

Release packaging writes `.release/onpath-<version>-<platform>-<arch>` and archive artifacts under `artifacts/release/`. Verification smokes the packaged `bin/onpath --help` command, runs the stuck-loop fixture through the packaged CLI, extracts the tarball, and spawns the extracted `bin/onpath-mcp` over stdio with an MCP SDK client.

## Config Location

Implemented source-build config behavior:

1. CLI flags.
2. Project JSON config from `onpath.config.json`.
3. Built-in defaults.

Use:

```bash
node packages/cli/dist/index.js config init
node packages/cli/dist/index.js config print
```

The current public source build records daemon readiness with:

```bash
node packages/cli/dist/index.js daemon start
node packages/cli/dist/index.js status
node packages/cli/dist/index.js daemon stop
```

This readiness marker is local state under `.onpath/`; it is not a persistent background process and does not add hidden PTY or shell control.

Do not add cloud-managed config in the POC. Team-managed policy or cloud-managed settings belong to later phases and require explicit enrollment.
