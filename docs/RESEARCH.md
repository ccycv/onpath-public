# Research Notes

Research date: 2026-06-04

The repository has no code yet, so this research identifies the initial development needs for the planned POC. Sources are official project documentation or primary repositories where possible.

## Key Findings

| Topic | Source | Finding | Project Implication |
| --- | --- | --- | --- |
| Node.js runtime | [Node.js releases](https://nodejs.org/en/about/previous-releases), [Node.js Release WG](https://github.com/nodejs/Release) | Node 24 is Active LTS on 2026-06-04. Node 22 is Maintenance LTS. Node 20 is EOL. | Use Node 24 LTS as the recommended runtime. Keep a compatibility floor at Node 22 only if native dependencies require it during early testing. |
| pnpm workspace | [pnpm workspaces](https://pnpm.io/workspaces) | pnpm workspaces require `pnpm-workspace.yaml`; `workspace:` prevents accidental registry resolution. | Use pnpm workspace and `workspace:*` for internal packages. |
| Turborepo | [Turborepo docs](https://turborepo.dev/docs) | Turborepo is a JS/TS build system for monorepos and can adopt existing package scripts. | Use Turborepo once more than one package has build/test/lint tasks. It is optional for the very first scaffold. |
| CLI framework | [Commander.js](https://github.com/tj/commander.js) | Commander supports nested commands, options, action handlers, executable subcommands, and async parsing. | Commander is enough for the POC CLI surface. |
| Runtime validation | [Zod](https://zod.dev/) | Zod is TypeScript-first, supports static inference, and requires TypeScript strict mode for supported usage. | Use Zod for event schema, config, detector inputs, daemon API payloads, and persisted records. |
| SQLite package | [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | better-sqlite3 supports transactions, WAL mode, and current supported Node versions. | Use it for local event storage. Enable WAL mode and keep queries small/synchronous in the local daemon. |
| PTY wrapper | [node-pty](https://github.com/microsoft/node-PTY) | node-pty forks pseudoterminals and supports Linux, macOS, and Windows. It warns that child processes run with parent permissions and it is not thread safe. | Use it for the generic terminal wrapper. Keep it local-only, avoid exposing PTY controls remotely, and isolate PTY handling in one process. |
| HTTP daemon | [Fastify docs](https://fastify.dev/docs/latest/) | Latest Fastify docs are v5.8.x as of this research date. | Use Fastify for local daemon HTTP only if the POC needs an HTTP control plane; otherwise keep CLI plus SQLite first. |
| Testing | [Vitest guide](https://vitest.dev/guide/) | Vitest requires Node >= 20 and Vite >= 6. | Use Vitest for detector, schema, store, CLI, and daemon tests. Node 24 satisfies requirements. |
| MCP | [MCP architecture](https://modelcontextprotocol.io/docs/learn/architecture), [MCP schema](https://modelcontextprotocol.io/specification/2025-11-25/schema) | MCP uses host/client/server roles, JSON-RPC data layer, tools/resources/prompts, and protocol negotiation. | Build a local MCP server only after core reports and findings exist. Expose read-first tools/resources and keep mutation narrow. |

## Stack Recommendation

Use this for the public POC:

- Language: TypeScript
- Runtime: Node.js 24 LTS recommended
- Package manager: pnpm
- Workspace: pnpm workspaces, with Turborepo added after package scripts exist
- CLI: Commander
- Validation: Zod
- Local DB: SQLite with better-sqlite3
- PTY wrapper: node-pty
- File watcher: chokidar
- Daemon HTTP: Fastify, only where needed
- Tests: Vitest
- Formatting/linting: ESLint and Prettier

## Research-Driven Needs

- Native dependency readiness must be verified early for `node-pty` and `better-sqlite3` on Node 24, macOS, Linux, and Windows.
- The terminal wrapper must be treated as sensitive because it launches child processes with the parent permission level.
- The event schema should be Zod-first and persisted as JSON plus indexed columns.
- The MCP server should be read-heavy at first: current session, findings, reports, and recovery prompts.
- The generic wrapper should ship before native adapters because it proves the POC without relying on changing agent-specific internals.
- Adapter implementation needs per-tool research at implementation time because coding-agent CLIs and hooks change frequently.

## Open Research Questions

- What are the current hook/plugin APIs for Claude Code, Codex CLI, OpenCode, and Cursor when implementation starts?
- Should the official binary token be mandatory on first run, or can the POC allow a local developer mode for source builds?
- Which signed detector pack format should be used later: plain JSON with signatures, WASM, or private npm packages?
- Does the first daemon need HTTP, or can CLI plus SQLite handle the POC?
- Should detector output use SARIF or a custom Markdown report only for the first release?
