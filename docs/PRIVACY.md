# Privacy

## Default Behavior

OnPath is local-first. The public source build does not upload session events, terminal output, reports, license status, or file paths by default.

Local session data is written under `.onpath/` in the monitored working directory unless a command or future config chooses another location.

## Stored Local Data

Local data can include:

- session metadata
- command text
- redacted terminal snippets
- normalized failure signatures
- file path hashes
- detector findings
- Markdown reports

Terminal output is redacted before persistence for common token, API key, password, and credential patterns.

Alpha reports and warning output are conservative by default. Local paths are hashed, command text is replaced with command hashes, failure excerpts and recovery prompts are hashed, policy reasons are hashed, and token-like values are redacted. A user can opt into local-only raw context with `--include-raw-local-data`; raw local paths additionally require `--no-redact-paths`.

`onpath data list`, `onpath data export`, and `onpath data delete` provide local inspection, strict-redacted export, and deletion without manual SQLite edits. `data export` omits raw cwd, command text, terminal text, report paths, recovery prompts, and failure excerpts by default. `data delete` removes database rows for the selected session and writes `.onpath/deleted-sessions.json` so local analytics can exclude queued summaries for deleted sessions.

## License Tokens

`onpath license login` stores a local token file for official distribution features. `onpath license status` reports token state and token hash only; it does not print the token and does not contact a remote entitlement service in the public source build.

License tokens must not be stored in project config, reports, or detector findings.

## Release Artifacts

Release artifacts must not include:

- private semantic detector implementations
- private detector packs
- cloud dashboard code
- hosted organization analytics code
- local user `.onpath/` databases
- local license token files

## Cloud API Boundary

The Phase 11 public Cloud API boundary is a typed client and mock-test surface. Public source builds do not contact a hosted API by default, and `onpath run` does not depend on cloud availability.

`onpath cloud status` reports disabled/offline cloud status and local token metadata without contacting a remote service. Cloud client results include token hashes only; raw tokens must not be printed.

Future hosted Cloud API behavior must be opt-in and documented before implementation. Failed cloud access must not break local monitoring.

Phase 6 follow-up streams must also satisfy [Phase 6 Security and Privacy Review](PHASE_6_SECURITY_PRIVACY_REVIEW.md):

- Semantic inference is disabled by default.
- Dashboard sync is opt-in and previewable.
- Organization analytics use aggregates with privacy thresholds.
- Cloud API clients use mocks for source-build tests.
- IDE extensions read local findings without PTY or shell-control surfaces.

## Semantic Inference Boundary

The Phase 7 public semantic boundary builds inference requests from redacted and truncated evidence. `remote` and `hybrid` modes require explicit opt-in in the semantic config. When semantic inference is disabled or unavailable, public deterministic detectors and local reports continue to work.

## Policy Boundary

The Phase 8 public policy engine reads explicitly provided local JSON policy files. `--team-policy` is a local file input and does not contact a team service. Policy decisions are stored locally as `policy.decision` events and rendered in reports.

## Sync Boundary

The Phase 9 public sync boundary is explicit and local. `onpath run` does not upload, enqueue, or flush sync payloads by default.

`onpath sync preview` renders redacted summary payloads from a selected local session. `onpath sync enqueue` stores those same payloads in a local queue and records `sync.queued` audit events. Public source builds do not include a hosted dashboard uploader.

Default sync summaries exclude raw command text, raw terminal excerpts, raw file paths, Windows-style path shapes, path-like command fragments, and un-hashed finding/report/policy summaries.

## Analytics Boundary

The Phase 10 public analytics boundary is local and aggregate-only. `onpath analytics summarize` reads an explicitly selected local sync queue and does not contact a remote service.

Analytics summaries use redacted Phase 9 payloads, privacy threshold suppression, retention filtering, and selected session deletion filtering. `onpath analytics summarize --deleted-sessions .onpath/deleted-sessions.json` reads deletion markers written by `onpath data delete`. Output must not include raw command text, raw terminal excerpts, raw file paths, or individual developer rankings.

## IDE Extension Boundary

The Phase 12 public IDE boundary is local, read-only, and offline. `onpath ide snapshot` reads an explicitly selected local event database and session, and it does not contact a remote service.

Default IDE snapshots hash cwd, command, and report paths. Finding summaries and recovery prompts sanitize path-like fragments and command references. Report text and raw local report paths are included only when explicitly requested with local CLI flags.

IDE capability manifests prohibit PTY write, shell execution, remote execution, default upload, and policy mutation.

## MCP Boundary

The public MCP boundary is local, read-only, and offline. `@onpath/mcp-server` reads explicitly selected local event databases and report files through stdio-oriented tool/resource/prompt handlers. It does not expose remote HTTP MCP, shell execution, PTY write, default upload, policy mutation, or finding acknowledgement.

Default MCP session and finding views hash cwd, command, and report paths through the same IDE snapshot sanitization path. Report text is returned only when a local caller explicitly requests the report tool/resource content.
