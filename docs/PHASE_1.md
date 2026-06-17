# Phase 1: Repository Scaffold

## Goal

Create the TypeScript workspace foundation for OnPath without adding product behavior.

Phase 1 is complete when a developer can install dependencies, inspect the planned package boundaries, and run the baseline repository checks for docs, typechecking, linting, and tests.

## Scope

Phase 1 includes:

- Git repository initialization.
- Public license confirmation and license file.
- pnpm workspace setup.
- Strict TypeScript configuration.
- ESLint, Prettier, and Vitest configuration.
- Initial package shells for the first implementation boundary.
- CI for docs, typecheck, lint, and tests.
- Drift map and drift baseline review after scaffold files are added.

Phase 1 does not include:

- `onpath run -- <command>` behavior.
- PTY execution.
- SQLite event persistence.
- Detector logic.
- File watching.
- Markdown session report generation.
- MCP server implementation.
- License/token runtime behavior.
- Native agent adapters.

## Prerequisites

Before Phase 2 starts, confirm or install:

- Node.js 24 LTS as the recommended runtime.
- pnpm 10.34.1 or a compatible version.
- Native build tools needed later for `node-pty` and `better-sqlite3`.
- Native SQLite tooling for debugging local databases.

Phase 1 resolved:

- Git repository initialization.
- Apache-2.0 license file.
- pnpm workspace and lockfile.
- TypeScript, ESLint, Prettier, and Vitest config.
- CI workflow.

Current local note:

- The active local shell is still running Node 22, while CI and project docs target Node 24 LTS.

## Package Boundary

Start with the smaller package shape from the architecture document:

```text
packages/core
packages/cli
packages/detectors
packages/event-store
packages/terminal-wrapper
```

Each package should include:

- `package.json`
- `tsconfig.json`
- `src/index.ts`
- A minimal test file where useful
- `build`, `typecheck`, `lint`, and `test` scripts

Internal dependencies should use `workspace:*`.

## Work Plan

### 1. Initialize Repository Hygiene

Status: complete.

Tasks:

- Run `git init` if this folder remains the project root.
- Add `.gitignore`.
- Add `.editorconfig`.
- Confirm Apache-2.0 and add `LICENSE`.
- Keep existing documentation and validation scripts unchanged unless links or drift mappings require updates.

Acceptance:

- `git status` works from the project root.
- Generated dependency and build artifacts are ignored.
- License choice is explicit before the first public commit.

### 2. Add pnpm Workspace

Status: complete.

Tasks:

- Add `pnpm-workspace.yaml`.
- Update root `package.json` for pnpm-oriented scripts.
- Add a package manager declaration when the pnpm version is chosen.
- Prefer `workspace:*` for internal package references.

Acceptance:

- `pnpm install` succeeds.
- Workspace packages are discovered by pnpm.
- Existing docs scripts still run.

### 3. Add TypeScript Tooling

Status: complete.

Tasks:

- Add root `tsconfig.json`.
- Add shared TypeScript settings for package builds.
- Enable strict typechecking.
- Use ESM-compatible Node settings that match the existing `"type": "module"` root package.

Acceptance:

- `pnpm typecheck` runs successfully across package shells.
- Package source files compile under strict TypeScript settings.

### 4. Add Formatting, Linting, and Tests

Status: complete.

Tasks:

- Add ESLint configuration.
- Add Prettier configuration.
- Add Vitest configuration.
- Add minimal tests only where they prove the scaffold is wired correctly.

Acceptance:

- `pnpm lint` succeeds.
- `pnpm test` succeeds.
- `pnpm format:check` or equivalent succeeds if added.

### 5. Scaffold Initial Packages

Status: complete.

Tasks:

- Create `packages/core` for shared types and utilities.
- Create `packages/cli` for the future command entry point.
- Create `packages/event-store` for the future SQLite persistence layer.
- Create `packages/detectors` for the future detector contract and engine.
- Create `packages/terminal-wrapper` for the future generic wrapper boundary.
- Avoid implementing runtime behavior beyond package exports and compile/test placeholders.

Acceptance:

- All packages can be built or typechecked.
- Package names, descriptions, and exports make their future responsibility clear.
- No package performs network calls.
- No package requires license checks for local tests.

### 6. Add CI

Status: complete.

Tasks:

- Add GitHub Actions workflow.
- Use Node 24 in CI.
- Enable pnpm through Corepack.
- Run install, docs checks, typecheck, lint, and tests.

Acceptance:

- CI commands match local development commands.
- CI includes `npm run docs:check` or an equivalent docs check path.
- The workflow avoids release, signing, or token behavior.

### 7. Review Drift Protection

Status: complete.

Tasks:

- Review `docs/drift-map.json` against new package paths.
- Ensure package paths map to the correct protected docs.
- Run `npm run docs:check`.
- Run `npm run docs:drift:update` only after the scaffold and docs are reviewed together.

Acceptance:

- `npm run docs:check` passes.
- Drift baseline represents the reviewed scaffold state.
- New documentation is linked from the tracker.

## Suggested Command Checklist

Use these commands for the current scaffold:

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
npm run docs:check
```

If the drift checker reports expected scaffold drift after docs review:

```bash
npm run docs:drift:update
npm run docs:check
```

## Deliverables

- Initialized git repository.
- `LICENSE` with Apache-2.0 text.
- `pnpm-workspace.yaml`.
- Root TypeScript, lint, format, and test configuration.
- Package shells under `packages/`.
- Root scripts for build, typecheck, lint, test, and docs checks.
- CI workflow.
- Updated docs tracker and drift baseline.

## Phase 1 Exit Criteria

Phase 1 is done when:

- A fresh checkout can install dependencies with pnpm.
- `pnpm typecheck` passes.
- `pnpm lint` passes.
- `pnpm test` passes.
- `npm run docs:check` passes.
- The initial package structure matches the architecture document.
- No product behavior has been implemented early.

## Risks and Notes

- Node 24 should be the default runtime target, but Node 22 compatibility may matter if native dependencies force it during early testing.
- `node-pty` and `better-sqlite3` compatibility should be verified early in Phase 2, not hidden inside scaffold work.
- Turborepo can wait until package scripts are useful enough to benefit from orchestration.
- Drift baseline updates should be deliberate, not mechanical.

## Handoff to Phase 2

Phase 2 can begin once the scaffold is stable. The next phase should implement the POC core in this order:

1. Event schema with Zod.
2. SQLite event store.
3. `onpath run -- <command>`.
4. PTY wrapper and session lifecycle.
5. File watcher.
6. Repeated command detector.
7. Repeated failure detector.
8. Local Markdown report.
