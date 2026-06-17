# Phase 5: Distribution and Open-Core

## Goal

Prepare OnPath for public release and define the paid extension path without weakening source-build development or local-first trust.

Status: complete for public distribution and open-core boundaries.

Phase 5 is complete when the public project can be packaged, verified, documented, and released with explicit open-core boundaries, while source builds still run local tests without contacting a license service.

## Scope

Phase 5 includes:

- Official binary packaging.
- Release verification workflow.
- License/token client for official distribution features.
- Clear source-build behavior that does not require license service access.
- Signed detector pack format.
- Pro loader interface.
- Public release docs and support policy.
- Packaging and distribution security checks.

Phase 5 does not include:

- Private semantic detector implementation.
- Private rule packs.
- Cloud dashboard implementation.
- Organization analytics.
- Billing portal.
- Team policy engine.
- IDE extensions.

## Requirements Covered

Phase 5 should satisfy:

| Requirement | Phase 5 Coverage |
| --- | --- |
| FR-013 | Basic license/token client for official binary behavior |
| NFR-001 | Preserve local-first defaults |
| NFR-002 | Preserve privacy-preserving storage and clear network behavior |
| NFR-005 | Improve cross-platform packaging target |
| NFR-008 | Preserve drift protection through release docs |

Phase 5 should also preserve the POC contracts from Phases 2-4.

## Starting Point

Earlier phases provide:

- Local CLI implementation.
- SQLite event store.
- Deterministic detectors.
- Markdown reports.
- Phase 3 demo artifacts.
- Phase 4 adapter support plan.
- Apache-2.0 license text.
- CI for docs, typecheck, lint, and tests.

Phase 5 should not introduce token checks that block ordinary local development or tests.

## Implemented Shape

Phase 5 added:

```text
packages/license-client
packages/detector-pack
packages/pro-loader
scripts/package-release.mjs
scripts/verify-release.mjs
docs/INSTALLATION.md
docs/SUPPORT.md
docs/PRIVACY.md
artifacts/release/
```

Release commands:

```bash
pnpm run release:package
pnpm run release:verify
```

Current verified local artifact:

- `artifacts/release/onpath-0.1.0-alpha.1-darwin-arm64.tar.gz`
- `artifacts/release/onpath-0.1.0-alpha.1-darwin-arm64.tar.gz.sha256`
- `artifacts/release/file-list.txt`
- `artifacts/release/alpha-smoke-report.md`
- `artifacts/release/alpha-smoke-transcript.txt`
- `artifacts/release/mcp-stdio-smoke-transcript.txt`

## Open-Core Boundary

Public source should include:

- CLI and generic wrapper.
- Public event schema and event store.
- Public deterministic detectors.
- Public adapter boundaries.
- Public report generation.
- Public license/token client interface.
- Public pro loader interface.
- Signature verification interface.

Private or paid surfaces should include:

- Private semantic detector implementation.
- Private detector packs.
- Pro engine downloads.
- Team dashboard.
- Organization analytics.
- Cloud API.
- Official support.

## Implementation Sequence

### 1. Define Packaging Targets

Status: complete.

Tasks:

- Choose official packaging targets for macOS, Linux, and Windows.
- Decide whether npm package installation is a public source-build path, official binary path, or both.
- Document native dependency expectations for `better-sqlite3` and PTY support.
- Add release artifact naming conventions.

Acceptance:

- Packaging targets are explicit.
- Source-build behavior remains documented.
- Native dependency failure behavior is clear.
- Release artifacts can be verified before publication.

### 2. Add Official Binary Packaging

Status: complete.

Tasks:

- Add packaging scripts for selected targets.
- Ensure `onpath` binary entry point works after packaging.
- Include license, README, and required notices.
- Preserve local data defaults and report generation.

Acceptance:

- Packaged binary can run `onpath --help`.
- Packaged binary can run the Phase 3 demo or equivalent smoke fixture.
- Package contents do not include private code.
- Package does not require cloud access for local monitoring.

### 3. Add Token Client Boundary

Status: complete.

Tasks:

- Define token storage location and redaction rules.
- Add `onpath license login` and `onpath license status` when ready.
- Make official binary entitlement failures explicit and user-readable.
- Keep source-build tests independent from token service calls.

Acceptance:

- Token behavior is transparent.
- Source builds can run tests without a token.
- No token is logged or persisted in reports.
- Offline behavior is documented.

### 4. Define Signed Detector Pack Format

Status: complete.

Tasks:

- Define public detector pack manifest shape.
- Define signature verification input and result types.
- Decide how public deterministic detectors and private packs share metadata.
- Document failure behavior for unsigned, expired, or incompatible packs.

Acceptance:

- Pack manifest fields are documented.
- Signature verification boundary is public and testable.
- Invalid packs fail closed for official distribution features.
- Public detectors continue to work without packs.

### 5. Add Pro Loader Interface

Status: complete.

Tasks:

- Define the public pro engine interface.
- Define loader lifecycle, version compatibility, and error handling.
- Ensure missing pro engine does not break public local features.
- Document private implementation exclusion from the public repo.

Acceptance:

- Public source exposes interfaces only.
- Missing pro engine produces clear status output.
- Public tests run without private artifacts.
- Private implementation cannot be accidentally bundled.

### 6. Publish Public Docs and Support Policy

Status: complete.

Tasks:

- Add installation and upgrade docs.
- Add support policy for source builds, official binaries, and paid features.
- Add privacy and telemetry statement.
- Add release checklist to the release runbook.
- Update tracker and drift baseline.

Acceptance:

- A new user can install and run OnPath from public docs.
- Paid feature boundaries are honest and explicit.
- Default behavior is documented as local-first.
- `npm run docs:check` passes.

## Testing Plan

Required tests:

- CLI packaged binary smoke test.
- Source-build test path without token service access.
- Token redaction tests.
- License status command tests.
- Signature verification tests for valid and invalid detector pack manifests.
- Pro loader interface tests for missing or incompatible private engine.
- Phase 3 demo regression.

Required verification commands:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm format:check
npm run docs:check
pnpm run demo:phase3
```

Release verification should include packaged binary smoke commands and packaged MCP stdio smoke commands.

Implemented release verification:

```bash
pnpm run release:package
pnpm run release:verify
```

## Security and Privacy Checks

Before Phase 5 is considered complete:

- Confirm no local session data is uploaded by default.
- Confirm token values are redacted from terminal snippets, logs, and reports.
- Confirm official binary entitlement checks do not pretend to be an unremovable moat.
- Confirm signed pack verification fails safely.
- Confirm package artifacts do not include private implementation files.
- Confirm package artifacts prune first-party source directories, test build output, TypeScript build info, declaration maps, and package `tsconfig.json` files, including nested pnpm workspace dependency copies.
- Confirm package artifacts include a checksum verified by `pnpm run release:verify`.
- Confirm the extracted release tarball exposes `bin/onpath-mcp` and lists read-only MCP tools over stdio.
- Confirm release docs describe offline behavior.

## Deliverables

- Packaging scripts and release artifact conventions.
- Token client boundary and `onpath license login/status`.
- Signed detector pack manifest and verification interface.
- Pro loader interface.
- Public installation, support, privacy, and release docs.
- Release verification checklist and smoke artifacts.
- Updated tracker and drift baseline.

## Phase 5 Exit Criteria

Phase 5 is done when:

- Official packaging targets are defined and smoke tested.
- Source builds run local tests without license service access.
- Token behavior is explicit and redacted.
- Signed detector pack and pro loader boundaries are public, testable, and private-code-free.
- Public docs explain installation, support, privacy, and open-core boundaries.
- Required tests and repository checks pass.
- Drift baseline is refreshed only after mapped docs are reviewed.

## Handoff to Phase 6

Phase 6 should expand beyond the public POC into advanced product surfaces:

1. Semantic loop detector.
2. Team policy engine.
3. Dashboard sync.
4. Organization analytics.
5. Cloud API.
6. IDE extensions.
