import path from "node:path";

import { type OnPathEvent } from "@onpath/core";
import {
  type TerminalRunResult,
  type TerminalProcessControl,
  type TerminalStream,
  runTerminalCommand
} from "@onpath/terminal-wrapper";

export type AdapterCapability =
  | "generic"
  | "identified"
  | "structured"
  | "interactive";

export type AdapterId =
  | "generic"
  | "claude-code"
  | "codex-cli"
  | "opencode"
  | "cursor-basic";

export type AdapterDetection = {
  adapterId: AdapterId;
  adapterName: string;
  agentName?: string;
  capability: AdapterCapability;
  confidence: number;
  commandName?: string;
  reason: string;
  source: "command" | "hint" | "fallback";
};

export type AdapterStartInput = {
  sessionId: string;
  command: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onControl?: (control: TerminalProcessControl) => void;
  onEvent: (event: OnPathEvent) => void | Promise<void>;
  onOutput?: (stream: TerminalStream, chunk: string) => void;
};

export type AdapterProcessControl = TerminalProcessControl;

export type AdapterSession = TerminalRunResult & {
  adapterId: AdapterId;
  capability: AdapterCapability;
};

export type AgentAdapter = {
  id: AdapterId;
  displayName: string;
  agentName?: string;
  capability: AdapterCapability;
  aliases: string[];
  commandNames: string[];
  detect: (command: string[]) => AdapterDetection | undefined;
  start: (input: AdapterStartInput) => Promise<AdapterSession>;
};

type AdapterDefinition = {
  id: AdapterId;
  displayName: string;
  agentName?: string;
  capability: AdapterCapability;
  aliases: string[];
  commandNames: string[];
  reason: string;
};

const identifiedDefinitions: AdapterDefinition[] = [
  {
    id: "claude-code",
    displayName: "Claude Code",
    agentName: "Claude Code",
    capability: "identified",
    aliases: ["claude", "claude-code", "anthropic-claude-code"],
    commandNames: ["claude"],
    reason: "command name matches the Claude Code CLI"
  },
  {
    id: "codex-cli",
    displayName: "Codex CLI",
    agentName: "Codex CLI",
    capability: "identified",
    aliases: ["codex", "codex-cli", "openai-codex"],
    commandNames: ["codex"],
    reason: "command name matches the OpenAI Codex CLI"
  },
  {
    id: "opencode",
    displayName: "OpenCode",
    agentName: "OpenCode",
    capability: "identified",
    aliases: ["opencode", "open-code"],
    commandNames: ["opencode"],
    reason: "command name matches the OpenCode CLI"
  },
  {
    id: "cursor-basic",
    displayName: "Cursor Agent CLI",
    agentName: "Cursor Agent",
    capability: "identified",
    aliases: ["cursor", "cursor-basic", "cursor-agent", "agent"],
    commandNames: ["cursor-agent", "agent"],
    reason: "command name matches the Cursor Agent CLI"
  }
];

export const genericAdapter: AgentAdapter = createAdapter({
  id: "generic",
  displayName: "Generic terminal wrapper",
  capability: "generic",
  aliases: ["generic", "terminal", "terminal-wrapper"],
  commandNames: [],
  reason: "unknown command shape uses the generic terminal wrapper"
});

export const identifiedAdapters: AgentAdapter[] =
  identifiedDefinitions.map(createAdapter);

export const adapterRegistry: AgentAdapter[] = [
  ...identifiedAdapters,
  genericAdapter
];

export function resolveAdapter(
  command: string[],
  hint?: string
): AdapterDetection {
  const normalizedHint = normalizeToken(hint);
  if (normalizedHint) {
    const hinted = adapterRegistry.find((adapter) =>
      adapter.aliases.some((alias) => normalizeToken(alias) === normalizedHint)
    );

    if (hinted) {
      return detectionForAdapter(hinted, "hint", {
        confidence: 1,
        reason: `explicit --agent hint resolved to ${hinted.displayName}`
      });
    }
  }

  for (const adapter of identifiedAdapters) {
    const detection = adapter.detect(command);
    if (detection) {
      return detection;
    }
  }

  const fallback = detectionForAdapter(genericAdapter, "fallback", {
    confidence: 0.1,
    reason: "no known adapter command shape matched"
  });
  return hint
    ? {
        ...fallback,
        agentName: hint,
        reason: `unknown --agent hint "${hint}" uses the generic terminal wrapper`
      }
    : fallback;
}

export function adapterForDetection(detection: AdapterDetection): AgentAdapter {
  return (
    adapterRegistry.find((adapter) => adapter.id === detection.adapterId) ??
    genericAdapter
  );
}

export function commandName(command: string[]): string | undefined {
  const executable = command[0];
  if (!executable) {
    return undefined;
  }

  const parsed = path.basename(executable.replace(/\\/gu, "/")).toLowerCase();
  return parsed.replace(/\.(?:cmd|exe|bat)$/u, "");
}

function createAdapter(definition: AdapterDefinition): AgentAdapter {
  const adapter: AgentAdapter = {
    ...definition,
    detect(command) {
      const name = commandName(command);
      if (!name || !definition.commandNames.includes(name)) {
        return undefined;
      }

      return detectionForAdapter(adapter, "command", {
        commandName: name,
        confidence:
          definition.id === "cursor-basic" && name === "agent" ? 0.75 : 0.95,
        reason: definition.reason
      });
    },
    async start(input) {
      const result = await runTerminalCommand(input);
      return {
        ...result,
        adapterId: definition.id,
        capability: definition.capability
      };
    }
  };
  return adapter;
}

function detectionForAdapter(
  adapter: AgentAdapter,
  source: AdapterDetection["source"],
  options: {
    confidence: number;
    reason: string;
    commandName?: string;
  }
): AdapterDetection {
  return {
    adapterId: adapter.id,
    adapterName: adapter.id,
    agentName: adapter.agentName,
    capability: adapter.capability,
    source,
    ...options
  };
}

function normalizeToken(value: string | undefined): string | undefined {
  return value?.trim().toLowerCase().replace(/_/gu, "-") || undefined;
}
