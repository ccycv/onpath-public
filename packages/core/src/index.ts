import { createHash, randomUUID } from "node:crypto";

import { z } from "zod";

export const EVENT_VERSION = 1;

export const eventSourceSchema = z.enum([
  "cli",
  "daemon",
  "terminal",
  "watcher",
  "detector",
  "policy",
  "sync",
  "adapter",
  "mcp"
]);

export const eventTypeSchema = z.enum([
  "session.started",
  "session.ended",
  "command.started",
  "command.ended",
  "terminal.output",
  "file.changed",
  "detector.finding",
  "policy.decision",
  "sync.queued",
  "sync.completed",
  "intervention.requested",
  "intervention.resolved",
  "report.generated"
]);

export const findingSeveritySchema = z.enum(["info", "warning", "critical"]);

export const interventionModeSchema = z.enum(["warn", "pause", "block"]);

const isoDateStringSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Expected an ISO-compatible date string"
  });

export const sessionStartedPayloadSchema = z.object({
  cwd: z.string().min(1),
  command: z.array(z.string()).min(1),
  agentName: z.string().optional(),
  adapterName: z.string().min(1),
  startedBy: z.enum(["run", "daemon", "mcp"]),
  configHash: z.string().min(1)
});

export const sessionEndedPayloadSchema = z.object({
  exitCode: z.number().int().nullable(),
  elapsedMs: z.number().int().nonnegative(),
  status: z.enum(["completed", "failed", "crashed"])
});

export const commandStartedPayloadSchema = z.object({
  commandText: z.string().min(1),
  normalizedCommand: z.string().min(1),
  commandHash: z.string().min(1),
  cwd: z.string().optional()
});

export const commandEndedPayloadSchema = z.object({
  commandHash: z.string().min(1),
  exitCode: z.number().int().optional(),
  durationMs: z.number().int().nonnegative().optional(),
  outputSignature: z.string().optional(),
  failureExcerpt: z.string().optional()
});

export const terminalOutputPayloadSchema = z.object({
  stream: z.enum(["stdout", "stderr", "combined"]),
  text: z.string(),
  redacted: z.literal(true),
  outputSignature: z.string().optional(),
  excerpt: z.string().optional()
});

export const fileChangedPayloadSchema = z.object({
  filePathHash: z.string().min(1),
  changeType: z.enum(["add", "change", "unlink"]),
  contentHash: z.string().optional(),
  displayPath: z.string().optional()
});

export const detectorFindingPayloadSchema = z.object({
  findingId: z.string().min(1),
  detectorId: z.string().min(1),
  severity: findingSeveritySchema,
  confidence: z.number().min(0).max(1),
  evidenceEventIds: z.array(z.string()).min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  recoveryPrompt: z.string().optional(),
  repeatedCommand: z.string().optional(),
  failureExcerpt: z.string().optional(),
  attempts: z.number().int().positive().optional(),
  elapsedMs: z.number().int().nonnegative().optional(),
  commandHash: z.string().optional(),
  outputSignature: z.string().optional(),
  filePathHash: z.string().optional(),
  fileChangeCount: z.number().int().positive().optional(),
  inferenceMode: z.enum(["local", "remote", "hybrid"]).optional(),
  explanation: z.string().optional(),
  remoteContacted: z.boolean().optional(),
  deterministicSupportEventIds: z.array(z.string()).optional()
});

export const interventionRequestedPayloadSchema = z.object({
  mode: interventionModeSchema,
  findingId: z.string().min(1),
  message: z.string().min(1)
});

export const interventionResolvedPayloadSchema = z.object({
  findingId: z.string().min(1),
  resolution: z.enum([
    "accepted",
    "bypassed",
    "continued",
    "blocked",
    "stopped"
  ])
});

export const reportGeneratedPayloadSchema = z.object({
  path: z.string().min(1),
  summary: z.string().min(1)
});

export const policyDecisionPayloadSchema = z.object({
  decisionId: z.string().min(1),
  ruleId: z.string().min(1),
  detectorId: z.string().min(1),
  findingId: z.string().min(1),
  action: z.enum(["warn", "pause", "block", "acknowledge", "bypass"]),
  reason: z.string().optional(),
  policySource: z.enum(["cli", "project", "user", "team", "default"]),
  severity: findingSeveritySchema,
  summary: z.string().min(1),
  requireReason: z.boolean()
});

export const syncPayloadClassSchema = z.enum([
  "session-summary",
  "finding-summary",
  "report-summary",
  "policy-decision",
  "intervention-requested",
  "intervention-resolved",
  "support-bundle"
]);

export const syncRedactionModeSchema = z.enum(["strict", "balanced"]);

export const syncEventBasePayloadSchema = z.object({
  payloadId: z.string().min(1),
  payloadClass: syncPayloadClassSchema,
  destination: z.literal("official-cloud"),
  redactionMode: syncRedactionModeSchema,
  remoteContacted: z.boolean()
});

export const syncQueuedPayloadSchema = syncEventBasePayloadSchema.extend({
  queuePathHash: z.string().min(1)
});

export const syncCompletedPayloadSchema = syncEventBasePayloadSchema.extend({
  status: z.enum(["sent", "failed", "skipped"]),
  attempts: z.number().int().nonnegative()
});

const baseEventSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  occurredAt: isoDateStringSchema,
  source: eventSourceSchema,
  version: z.literal(EVENT_VERSION)
});

export const agentStallEventSchema = z.discriminatedUnion("type", [
  baseEventSchema.extend({
    type: z.literal("session.started"),
    payload: sessionStartedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("session.ended"),
    payload: sessionEndedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("command.started"),
    payload: commandStartedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("command.ended"),
    payload: commandEndedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("terminal.output"),
    payload: terminalOutputPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("file.changed"),
    payload: fileChangedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("detector.finding"),
    payload: detectorFindingPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("policy.decision"),
    payload: policyDecisionPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("sync.queued"),
    payload: syncQueuedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("sync.completed"),
    payload: syncCompletedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("intervention.requested"),
    payload: interventionRequestedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("intervention.resolved"),
    payload: interventionResolvedPayloadSchema
  }),
  baseEventSchema.extend({
    type: z.literal("report.generated"),
    payload: reportGeneratedPayloadSchema
  })
]);

export type OnPathEvent = z.infer<typeof agentStallEventSchema>;
export type EventType = z.infer<typeof eventTypeSchema>;
export type EventSource = z.infer<typeof eventSourceSchema>;
export type FindingSeverity = z.infer<typeof findingSeveritySchema>;
export type InterventionMode = z.infer<typeof interventionModeSchema>;
export type SessionStartedPayload = z.infer<typeof sessionStartedPayloadSchema>;
export type CommandStartedPayload = z.infer<typeof commandStartedPayloadSchema>;
export type CommandEndedPayload = z.infer<typeof commandEndedPayloadSchema>;
export type DetectorFindingPayload = z.infer<
  typeof detectorFindingPayloadSchema
>;
export type PolicyDecisionPayload = z.infer<typeof policyDecisionPayloadSchema>;
export type SyncQueuedPayload = z.infer<typeof syncQueuedPayloadSchema>;
export type SyncCompletedPayload = z.infer<typeof syncCompletedPayloadSchema>;
export type FileChangedPayload = z.infer<typeof fileChangedPayloadSchema>;

export type OnPathEventInput = Omit<
  OnPathEvent,
  "id" | "occurredAt" | "version"
> & {
  id?: string;
  occurredAt?: string;
  version?: 1;
};

export type OutputSignature = {
  signature: string;
  normalized: string;
  excerpt: string;
};

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createEvent(input: OnPathEventInput): OnPathEvent {
  return agentStallEventSchema.parse({
    ...input,
    id: input.id ?? createId("evt"),
    occurredAt: input.occurredAt ?? nowIso(),
    version: EVENT_VERSION
  });
}

export function validateEvent(event: unknown): OnPathEvent {
  return agentStallEventSchema.parse(event);
}

export function hashString(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashJson(value: unknown): string {
  return hashString(JSON.stringify(value));
}

export function normalizeCommand(command: string | string[]): string {
  const text = Array.isArray(command) ? command.join(" ") : command;
  return text.trim().replace(/\s+/g, " ");
}

export function stripAnsi(text: string): string {
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

export function redactSecrets(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(
      /\b(?:sk|pk|rk|ghp|github_pat)_[A-Za-z0-9_=-]{12,}\b/g,
      "[REDACTED_TOKEN]"
    )
    .replace(
      /\b(?:api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^"'\s]+/gi,
      "$1=[REDACTED]"
    )
    .replace(
      /\b[A-Za-z0-9_/-]{32,}\.[A-Za-z0-9_/-]{16,}\.[A-Za-z0-9_/-]{16,}\b/g,
      "[REDACTED_JWT]"
    );
}

export function redactPathLikeText(text: string): string {
  return text
    .replace(/\b[A-Za-z]:\\(?:[^\\\s"'<>|]+\\)*[^\\\s"'<>|]+/g, redactPathToken)
    .replace(/\b[A-Za-z]:\/(?:[^/\s"'<>|]+\/)*[^/\s"'<>|]+/g, redactPathToken)
    .replace(
      /(?<![:\w])\/(?:[A-Za-z0-9._-]+\/){1,}[A-Za-z0-9._-]+(?:\.[A-Za-z0-9._-]+)?/g,
      redactPathToken
    )
    .replace(
      /\b(?:\.{1,2}\/)?(?:[A-Za-z0-9._-]+\/){1,}[A-Za-z0-9._-]+\.[A-Za-z0-9._-]+\b/g,
      redactPathToken
    )
    .replace(
      /\b(?:\.{1,2}\\)?(?:[A-Za-z0-9._-]+\\){1,}[A-Za-z0-9._-]+\.[A-Za-z0-9._-]+\b/g,
      redactPathToken
    );
}

export function redactSensitiveText(text: string): string {
  return redactPathLikeText(redactSecrets(text));
}

export function normalizeOutput(text: string): string {
  const withoutAnsi = stripAnsi(text);
  const lines = withoutAnsi
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const relevant = lines.filter((line) =>
    /error|fail|failed|expected|received|exception|traceback|assert/i.test(line)
  );

  const selected = relevant.length > 0 ? relevant.slice(-12) : lines.slice(-12);
  return selected
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function createOutputSignature(text: string): OutputSignature {
  const redacted = redactSecrets(text);
  const normalized = normalizeOutput(redacted);
  const excerpt = normalized.slice(0, 500);
  return {
    signature: hashString(normalized),
    normalized,
    excerpt
  };
}

export function redactPath(path: string): string {
  return hashString(path).slice(0, 16);
}

function redactPathToken(value: string): string {
  return `[path:${redactPath(value)}]`;
}

export function displayDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes === 0) {
    return `${seconds}s`;
  }
  return `${minutes}m ${remainingSeconds}s`;
}
