# Adapter Specification

## Strategy

The generic terminal wrapper is the POC foundation. Native adapters should only add richer metadata and better lifecycle signals after the generic path works.

All adapters must normalize their observations into the same event schema.

## Adapter Contract

```ts
type AgentAdapter = {
  id: string;
  displayName: string;
  agentName?: string;
  capability: "generic" | "identified" | "structured" | "interactive";
  aliases: string[];
  commandNames: string[];
  detect(command: string[]): AdapterDetection;
  start(input: AdapterStartInput): Promise<AdapterSession>;
};
```

Current implementation location:

```text
packages/adapters
```

The Phase 4 implementation uses identified adapters. Each identified adapter detects a known command shape, enriches `session.started` with `agentName` and `adapterName`, then runs through the same generic terminal wrapper used by unknown commands.

## Generic Terminal Wrapper

Priority: P0

Responsibilities:

- Start child process through PTY where supported.
- Stream child output faithfully.
- Detect likely command attempts from terminal output and shell markers.
- Emit session and terminal events.
- Preserve child exit code.

Security constraints:

- Never expose PTY control to remote clients.
- Run child process with current user permissions only.
- Keep PTY handling in one process because node-pty is not thread safe.

## File Watcher

Priority: P0

Responsibilities:

- Watch project files during a session.
- Ignore common generated directories.
- Emit `file.changed` events with path hash and content hash where allowed.

Default ignored paths:

- `.git`
- `node_modules`
- `dist`
- `build`
- `.turbo`
- `coverage`
- `.next`
- `out`

## Native Adapter Plan

| Adapter | Priority | First Behavior |
| --- | --- | --- |
| Claude Code | P2 | Implemented as identified adapter for `claude`. |
| Codex CLI | P2 | Implemented as identified adapter for `codex`. |
| OpenCode | P2 | Implemented as identified adapter for `opencode`. |
| Cursor basic | P2 | Implemented as identified adapter for `cursor-agent` and `agent`. |

Implementation-time research is required for each native adapter because agent CLIs and hook surfaces change.

## Phase 4 Research Snapshot

Research date: 2026-06-05.

Official sources reviewed:

- [Claude Code CLI reference](https://code.claude.com/docs/en/cli-usage): documents `claude`, `claude -p`, resume, auth, agent, daemon, and remote-control command shapes.
- [OpenAI Codex repository](https://github.com/openai/codex): documents Codex CLI as a local terminal coding agent, install options, and `codex` as the startup command.
- [OpenCode CLI docs](https://opencode.ai/docs/cli/): documents `opencode`, `opencode run`, `opencode serve`, `opencode session`, `opencode export`, and related flags.
- [Cursor CLI page](https://cursor.com/en-US/cli) and [Cursor CLI docs](https://docs.cursor.com/en/cli/overview): document Cursor Agent CLI installation and interactive/headless usage. Current docs and product pages show both `cursor-agent` and `agent` command shapes.

Local version observations on 2026-06-05:

| Target | Local command | Observed version |
| --- | --- | --- |
| Claude Code | `claude --version` | `2.1.131 (Claude Code)` |
| Codex CLI | `codex --version` | `codex-cli 0.136.0-alpha.2` |
| OpenCode | `opencode --version` | `1.15.7` |
| Cursor Agent CLI | `cursor-agent --version` | `2026.05.05-84a231c` |
| Cursor Agent CLI alias | `agent --version` | `2026.05.05-84a231c` |

Capability decision:

- Claude Code, Codex CLI, OpenCode, and Cursor basic are `identified` in Phase 4.
- The generic wrapper remains the execution mechanism for all identified adapters.
- Structured surfaces such as OpenCode JSON output, Cursor print output, Claude background/session commands, and remote-control/server modes are research inputs only for Phase 4. They should not be treated as stable normalized event sources until a later phase designs per-agent structured ingestion.
- Interactive pause/block through native agent UI is out of scope for Phase 4.

## Detection Matrix

| Adapter ID | Display Name | Command Shapes | Aliases for `--agent` | Capability |
| --- | --- | --- | --- | --- |
| `generic` | Generic terminal wrapper | any unknown command | `generic`, `terminal`, `terminal-wrapper` | `generic` |
| `claude-code` | Claude Code | `claude` | `claude`, `claude-code`, `anthropic-claude-code` | `identified` |
| `codex-cli` | Codex CLI | `codex` | `codex`, `codex-cli`, `openai-codex` | `identified` |
| `opencode` | OpenCode | `opencode` | `opencode`, `open-code` | `identified` |
| `cursor-basic` | Cursor Agent CLI | `cursor-agent`, `agent` | `cursor`, `cursor-basic`, `cursor-agent`, `agent` | `identified` |

Unknown `--agent` hints are preserved as `agentName` labels while execution falls back to the generic wrapper.

## Adapter Capability Levels

| Level | Capability |
| --- | --- |
| `generic` | Runs through PTY and observes terminal/file events. |
| `identified` | Knows the agent name and command shape. |
| `structured` | Receives structured command/action events from the agent. |
| `interactive` | Can pause, warn, or block through native UI/hook. |

The POC only requires `generic` and `identified`.

## Adapter Output

Adapters should not emit product-specific warnings. They emit events. The detector engine owns findings and interventions.

Phase 4 identified adapters do not emit additional events beyond the generic wrapper path. Their primary output is `session.started` metadata:

- `adapterName`
- `agentName`
- adapter-aware config hash

The event store persists the adapter label in the `sessions.adapter_name` column.
