# MCP Server Specification

## Scope

The MCP server is a P2 feature for the public POC. It should expose local OnPath context to compatible hosts without becoming the critical path for monitoring.

MCP should be local-only at first.

Status: implemented as a public read-only package boundary in `packages/mcp-server` with an SDK-backed stdio entrypoint.

## Architecture Notes

MCP uses host, client, and server roles. A host creates a client for each server. The data layer is JSON-RPC based and exposes primitives such as tools, resources, and prompts.

For OnPath:

- Host: coding assistant or editor that connects to the server.
- MCP server: local OnPath process.
- Data source: local SQLite event store and generated reports.

Phase 12 IDE snapshots read local findings directly from the event store and reports. Future IDE integrations may also read findings through local MCP tools, but MCP must remain read-heavy and must not gain PTY write control.

## Transport

Initial transport:

- STDIO for local MCP clients.

Do not expose remote HTTP MCP in the public POC.

The public package exposes stdio descriptors, handlers, and a real JSON-RPC stdio server with `transport: "stdio"` and `boundaryVersion: 1`. It uses the official MCP TypeScript SDK for server registration and stdio transport. It does not bundle a remote HTTP transport or a hosted MCP service.

Build and run the local stdio server with workspace discovery:

```bash
pnpm --filter @onpath/mcp-server build
node packages/mcp-server/dist/stdio.js --workspace .
```

Packaged installs expose the same entrypoint as:

```bash
onpath-mcp --workspace .
```

`--db <events.sqlite>` remains supported for pinned single-database setups. `--workspace <path>` may be passed more than once. The server discovers `.onpath/events.sqlite` under configured workspaces and exposes project IDs so hosts can choose a project without hardcoding database paths.

The CLI provides one-command setup for supported local AI tools:

```bash
onpath mcp install codex --workspace .
onpath mcp install claude --workspace .
onpath mcp install cursor --workspace .
```

## Tools

| Tool | Purpose | Mutates State |
| --- | --- | --- |
| `onpath_discover_projects` | Return discovered local OnPath projects and project IDs. | No |
| `onpath_get_current_session` | Return active session metadata. | No |
| `onpath_list_findings` | Return findings for a session. | No |
| `onpath_get_report` | Return report path or report text. | No |
| `onpath_get_recovery_prompt` | Return deterministic recovery prompt for a finding. | No |
| `onpath_acknowledge_finding` | Mark finding acknowledged. | Yes, P2 only |

Implemented public tools are read-only: `onpath_discover_projects`, `onpath_get_current_session`, `onpath_list_findings`, `onpath_get_report`, and `onpath_get_recovery_prompt`.

Read tools accept optional `projectId`, `cwd`, `projectPath`, or `databasePath` arguments. If none is provided, the server uses the latest discovered project.

`onpath_acknowledge_finding` remains unimplemented in public source until mutation design and audit logging are approved. The public capability manifest marks `acknowledge-finding` and `policy-mutation` as prohibited.

## Resources

| Resource | Purpose |
| --- | --- |
| `onpath://projects` | List discovered projects with project IDs and hashed paths. |
| `onpath://projects/{id}/sessions` | List recent sessions for one discovered project. |
| `onpath://sessions` | List recent sessions. |
| `onpath://sessions/{id}` | Session metadata and summary. |
| `onpath://sessions/{id}/findings` | Findings and evidence. |
| `onpath://sessions/{id}/report` | Markdown report. |

## Prompts

| Prompt | Purpose |
| --- | --- |
| `onpath_recover_from_repeated_failure` | Guide an agent to stop editing and analyze the repeated failure. |
| `onpath_summarize_session` | Summarize recent findings and next steps. |

Prompts are deterministic local prompt builders. They do not call an LLM or remote service.

## Security Requirements

- Local transport only in the POC.
- No shell execution tools.
- No direct PTY control through MCP.
- Read operations first; mutation requires explicit design and logging.
- Redact secrets and respect report path redaction settings.
- Future IDE integrations must not use MCP as a remote execution bridge.
- Capability manifests must expose read-only/offline/local-only behavior and prohibited PTY, shell, remote execution, upload, policy mutation, and acknowledge-finding capabilities.

## Versioning

- The public implementation records `boundaryVersion: 1` for the OnPath MCP boundary.
- Do not hard-code a stale external MCP protocol version in this specification.
- Add compatibility tests for tool schemas.
