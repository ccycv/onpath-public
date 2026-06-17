# OnPath

OnPath is a local safety and progress monitor for AI coding agents. It watches agent sessions for repeated commands, unchanged failures, no-progress loops, and budget burn, then warns, pauses, blocks, or produces a recovery prompt.

This repository currently contains the development documentation foundation, the TypeScript workspace scaffold, the Phase 2 local POC core, the Phase 3 stuck-loop demonstration fixture, the Phase 4 identified adapter expansion, the Phase 5 distribution/open-core boundaries, the Phase 6 later-expansion planning set, the Phase 7 semantic detector public boundary, the Phase 8 local policy engine, the Phase 9 opt-in sync boundary, the Phase 10 local aggregate analytics boundary, the Phase 11 public Cloud API client boundary, the Phase 12 read-only IDE extension boundary, and the local read-only MCP server boundary. The product brief came from the attached POC notes, and the implementation docs are organized around the first local-first public POC.

## POC Command

After installing dependencies and building the workspace:

```bash
pnpm build
node packages/cli/dist/index.js run -- <agent-command>
```

The command records local session events under `.onpath/`, emits deterministic warnings for repeated commands or unchanged failures, and writes a Markdown session report.

Known agent command shapes are labeled automatically for Claude Code, Codex CLI, OpenCode, and Cursor Agent CLI. Unknown commands continue through the generic terminal wrapper.

## Sync Preview

Phase 9 adds explicit local sync preview and queue commands. They do not upload anything by default:

```bash
node packages/cli/dist/index.js sync preview --db .onpath/events.sqlite --session <session-id>
node packages/cli/dist/index.js sync enqueue --db .onpath/events.sqlite --session <session-id> --queue .onpath/sync
```

Preview renders the same redacted payloads that enqueue stores locally.

## Analytics Summary

Phase 10 adds local aggregate analytics over explicit sync queue payloads. It does not upload anything:

```bash
node packages/cli/dist/index.js analytics summarize --queue .onpath/sync
node packages/cli/dist/index.js analytics summarize --queue .onpath/sync --privacy-threshold 3 --json
```

Summaries include privacy-thresholded aggregate counts and exclude raw command text, raw terminal excerpts, and raw file paths.

## Cloud Status

Phase 11 adds a Cloud API client boundary and an offline status command. Public source builds do not contact a hosted API by default:

```bash
node packages/cli/dist/index.js cloud status
```

Cloud client tests use local mock transports for entitlement, detector-pack, pro-engine, sync, support, rate-limit, and offline behavior.

## Local Readiness

Source builds include local readiness commands for config, status, daemon marker state, and diagnostics:

```bash
node packages/cli/dist/index.js config init
node packages/cli/dist/index.js config print
node packages/cli/dist/index.js status
node packages/cli/dist/index.js report
node packages/cli/dist/index.js doctor
```

`daemon start` and `daemon stop` manage a transparent local readiness marker under `.onpath/`; they do not launch a hidden remote controller.

## Quickstart

Use [Quickstart](docs/QUICKSTART.md) for first-run source install, monitored command examples, report inspection, data export/delete, MCP stdio setup, and troubleshooting.

## MCP Boundary

`@onpath/mcp-server` exposes local read-only MCP tools, resources, and prompts for project discovery, sessions, findings, reports, and recovery prompts through an SDK-backed stdio server. It is offline and does not expose PTY write, shell execution, remote HTTP MCP, upload, policy mutation, or finding acknowledgement.

Install it into a supported local AI tool for the current workspace:

```bash
onpath mcp install codex --workspace .
onpath mcp install claude --workspace .
onpath mcp install cursor --workspace .
```

```bash
node packages/mcp-server/dist/stdio.js --workspace .
```

## IDE Snapshot

Phase 12 adds a read-only local IDE snapshot protocol. It does not expose PTY write, shell execution, remote execution, default upload, or policy mutation:

```bash
node packages/cli/dist/index.js ide snapshot --db .onpath/events.sqlite --session <session-id>
```

## Phase 3 Demo

Run the deterministic stuck-loop POC demonstration:

```bash
pnpm run demo:phase3
```

The demo builds the workspace, runs `examples/stuck-loop-fixture` through
`onpath run --`, captures four unchanged failing test attempts, verifies
SQLite/report evidence, and writes local review artifacts under
`artifacts/phase-3/`.

## Verification

Run the public source checks:

```bash
pnpm run ci
```

## Documentation

Key docs:

- [Product Scope](docs/PRODUCT.md)
- [Research Notes](docs/RESEARCH.md)
- [Requirements](docs/REQUIREMENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Installation](docs/INSTALLATION.md)
- [Quickstart](docs/QUICKSTART.md)
- [Support Policy](docs/SUPPORT.md)
- [Privacy](docs/PRIVACY.md)
- [Phase 1 Plan](docs/PHASE_1.md)
- [Phase 2 Plan](docs/PHASE_2.md)
- [Phase 3 Plan](docs/PHASE_3.md)
- [Phase 4 Plan](docs/PHASE_4.md)
- [Phase 5 Plan](docs/PHASE_5.md)
- [Phase 6 Plan](docs/PHASE_6.md)
- [Phase 6 Evaluation Fixture Catalog](docs/PHASE_6_EVALUATION_FIXTURES.md)
- [Phase 7 Semantic Detector Plan](docs/PHASE_7_SEMANTIC_DETECTOR.md)
- [Phase 8 Team Policy Plan](docs/PHASE_8_TEAM_POLICY.md)
- [Phase 9 Dashboard Sync Plan](docs/PHASE_9_DASHBOARD_SYNC.md)
- [Phase 10 Organization Analytics Plan](docs/PHASE_10_ORGANIZATION_ANALYTICS.md)
- [Phase 11 Cloud API Plan](docs/PHASE_11_CLOUD_API.md)
- [Phase 12 IDE Extensions Plan](docs/PHASE_12_IDE_EXTENSIONS.md)

## Verification

The docs include lightweight checks:

```bash
npm run docs:links
```

The workspace is intentionally local-first. Phase 2, Phase 3, Phase 4, and Phase 5 public behavior is implemented without cloud sync, license-service requirements for source builds, MCP, or structured native agent control. Phase 6 keeps later streams behind explicit gates. Phase 7 adds semantic detector contracts and fixtures while keeping inference disabled by default. Phase 8 adds local policy evaluation without team services. Phase 9 adds previewable sync summaries and local queues without a hosted dashboard uploader. Phase 10 adds local aggregate analytics over redacted queues without hosted dashboards or raw analytics uploads. Phase 11 adds Cloud API contracts and mocks without bundling hosted service code or making local monitoring cloud-dependent. Phase 12 adds local read-only IDE snapshots without editor-side execution control.
