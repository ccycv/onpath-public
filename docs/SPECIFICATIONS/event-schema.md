# Event Schema Specification

## Goals

The event schema must normalize data from generic terminal wrapping and future native adapters. It should be validated at runtime and persisted locally.

## Event Envelope

```ts
type OnPathEvent = {
  id: string;
  sessionId: string;
  type: string;
  occurredAt: string;
  source:
    | "cli"
    | "daemon"
    | "terminal"
    | "watcher"
    | "detector"
    | "policy"
    | "sync"
    | "adapter"
    | "mcp";
  version: 1;
  payload: unknown;
};
```

Use Zod as the source of truth for runtime validation and TypeScript inference.

## Event Types

| Type                     | Purpose                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| `session.started`        | Session metadata captured before child launch.                         |
| `session.ended`          | Session completion, exit code, elapsed time.                           |
| `command.started`        | Detected command attempt.                                              |
| `command.ended`          | Command exit status and duration.                                      |
| `terminal.output`        | Redacted terminal output chunk.                                        |
| `file.changed`           | File path hash, change type, content hash if available.                |
| `detector.finding`       | Detector result with evidence.                                         |
| `policy.decision`        | Policy action chosen for a finding.                                    |
| `intervention.requested` | Warning, pause, or block requested.                                    |
| `intervention.resolved`  | User accepted, bypassed, continued, or OnPath blocked/stopped the run. |
| `report.generated`       | Local report path and summary.                                         |
| `sync.queued`            | Opt-in sync payload queued locally.                                    |
| `sync.completed`         | Opt-in sync payload delivery result.                                   |

Semantic detector findings may carry additional optional payload fields:

```ts
type SemanticFindingFields = {
  inferenceMode?: "local" | "remote" | "hybrid";
  explanation?: string;
  remoteContacted?: boolean;
  deterministicSupportEventIds?: string[];
};
```

These fields are used by the Phase 7 public semantic boundary and report renderer. They do not imply that semantic inference is enabled by default.

Repeated edit findings may carry additional optional payload fields:

```ts
type FileFindingFields = {
  filePathHash?: string;
  fileChangeCount?: number;
};
```

These fields let reports, sync summaries, local analytics, and SQLite indexes explain repeated file-edit evidence without storing raw local paths.

## Session Payload

```ts
type SessionStartedPayload = {
  cwd: string;
  command: string[];
  agentName?: string;
  adapterName: string;
  startedBy: "run" | "daemon" | "mcp";
  configHash: string;
};
```

## Command Payload

```ts
type CommandStartedPayload = {
  commandText: string;
  normalizedCommand: string;
  commandHash: string;
  cwd?: string;
};

type CommandEndedPayload = {
  commandHash: string;
  exitCode?: number;
  durationMs?: number;
  outputSignature?: string;
};
```

## Output Signature

The POC signature should:

- Strip ANSI control sequences.
- Normalize whitespace.
- Keep the most relevant error lines.
- Hash normalized output.
- Store a short display excerpt after redaction.

## SQLite Tables

```text
sessions
  id text primary key
  started_at text not null
  ended_at text
  cwd text not null
  command_json text not null
  adapter_name text not null
  status text not null

events
  id text primary key
  session_id text not null
  type text not null
  source text not null
  occurred_at text not null
  payload_json text not null
  command_hash text
  output_signature text
  file_path_hash text

findings
  id text primary key
  session_id text not null
  detector_id text not null
  severity text not null
  created_at text not null
  evidence_json text not null
  recovery_prompt text

reports
  id text primary key
  session_id text not null
  generated_at text not null
  path text not null
```

## Privacy Requirements

- Redact common secret patterns before storing output.
- Prefer hashes for file paths in event records.
- Allow reports to include paths only when config permits it.
- Do not upload events by default.
- Future analytics, cloud, and IDE events must preserve local-first defaults and record whether remote contact occurred. Phase 9 sync events are local audit events and do not imply upload by default.

## Policy and Sync Payloads

Implemented policy payload:

```ts
type PolicyDecisionPayload = {
  decisionId: string;
  ruleId: string;
  detectorId: string;
  findingId: string;
  action: "warn" | "pause" | "block" | "acknowledge" | "bypass";
  reason?: string;
  policySource: "cli" | "project" | "user" | "team" | "default";
  severity: "info" | "warning" | "critical";
  summary: string;
  requireReason: boolean;
};
```

Implemented sync audit payloads:

```ts
type SyncEventBasePayload = {
  payloadId: string;
  payloadClass:
    | "session-summary"
    | "finding-summary"
    | "report-summary"
    | "policy-decision"
    | "intervention-requested"
    | "intervention-resolved"
    | "support-bundle";
  destination: "official-cloud";
  redactionMode: "strict" | "balanced";
  remoteContacted: boolean;
};

type SyncQueuedPayload = SyncEventBasePayload & {
  queuePathHash: string;
};

type SyncCompletedPayload = SyncEventBasePayload & {
  status: "sent" | "failed" | "skipped";
  attempts: number;
};
```

`sync.queued` is emitted only by explicit sync enqueue behavior. `sync.completed` is available for future queue flushing integrations and mock tests. Neither event uploads raw events or terminal output.

## Schema Versioning

- Start at event envelope `version: 1`.
- Add migrations for persisted SQLite changes.
- Never silently reinterpret old payloads.
- Keep schema compatibility documented in this file.
