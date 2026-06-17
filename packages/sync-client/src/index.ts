import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { z } from "zod";

import {
  type OnPathEvent,
  createEvent,
  createId,
  hashJson,
  hashString,
  redactPath,
  redactSecrets
} from "@onpath/core";

export const SYNC_PAYLOAD_SCHEMA_VERSION = 1;
export const DEFAULT_SYNC_DESTINATION = "official-cloud";
export const DEFAULT_SYNC_QUEUE_FILE = "sync-queue.json";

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
export const syncAgentKeySchema = z.enum([
  "codex",
  "claude",
  "cursor",
  "opencode",
  "agent"
]);

const baseSyncPayloadSchema = z
  .object({
    schemaVersion: z.literal(SYNC_PAYLOAD_SCHEMA_VERSION),
    payloadId: z.string().min(1),
    payloadClass: syncPayloadClassSchema,
    sessionId: z.string().min(1),
    createdAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Expected an ISO-compatible date string"
    }),
    sourceEventId: z.string().min(1).optional(),
    redactionMode: syncRedactionModeSchema,
    destination: z.literal(DEFAULT_SYNC_DESTINATION),
    rawIncluded: z.literal(false)
  })
  .strict();

export const sessionSummaryPayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("session-summary"),
    agentKey: syncAgentKeySchema,
    adapterNameHash: z.string().min(1),
    startedBy: z.enum(["run", "daemon", "mcp"])
  })
  .strict();

export const findingSummaryPayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("finding-summary"),
    findingId: z.string().min(1),
    detectorId: z.string().min(1),
    severity: z.enum(["info", "warning", "critical"]),
    confidence: z.number().min(0).max(1),
    evidenceEventCount: z.number().int().nonnegative(),
    evidenceEventIdsHash: z.string().min(1),
    titleHash: z.string().min(1),
    summaryHash: z.string().min(1),
    recoveryPromptHash: z.string().min(1).optional(),
    attempts: z.number().int().positive().optional(),
    elapsedMs: z.number().int().nonnegative().optional(),
    commandHash: z.string().min(1).optional(),
    outputSignature: z.string().min(1).optional(),
    filePathHash: z.string().min(1).optional(),
    fileChangeCount: z.number().int().positive().optional(),
    inferenceMode: z.enum(["local", "remote", "hybrid"]).optional(),
    remoteContacted: z.boolean().optional(),
    deterministicSupportEventIdsHash: z.string().min(1).optional()
  })
  .strict();

export const reportSummaryPayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("report-summary"),
    reportPathHash: z.string().min(1),
    summaryHash: z.string().min(1)
  })
  .strict();

export const policyDecisionSummaryPayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("policy-decision"),
    decisionId: z.string().min(1),
    ruleId: z.string().min(1),
    detectorId: z.string().min(1),
    findingId: z.string().min(1),
    action: z.enum(["warn", "pause", "block", "acknowledge", "bypass"]),
    policySource: z.enum(["cli", "project", "user", "team", "default"]),
    severity: z.enum(["info", "warning", "critical"]),
    reasonHash: z.string().min(1).optional(),
    summaryHash: z.string().min(1),
    requireReason: z.boolean()
  })
  .strict();

export const interventionRequestedSummaryPayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("intervention-requested"),
    mode: z.enum(["warn", "pause", "block"]),
    findingId: z.string().min(1),
    messageHash: z.string().min(1)
  })
  .strict();

export const interventionResolvedSummaryPayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("intervention-resolved"),
    findingId: z.string().min(1),
    resolution: z.enum([
      "accepted",
      "bypassed",
      "continued",
      "blocked",
      "stopped"
    ])
  })
  .strict();

export const supportBundlePayloadSchema = baseSyncPayloadSchema
  .extend({
    payloadClass: z.literal("support-bundle"),
    supportBundleId: z.string().min(1),
    confirmedAt: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "Expected an ISO-compatible date string"
      }),
    reasonHash: z.string().min(1),
    includedPayloadIds: z.array(z.string().min(1)),
    explicitSupportConsent: z.literal(true)
  })
  .strict();

export const syncPayloadSchema = z.discriminatedUnion("payloadClass", [
  sessionSummaryPayloadSchema,
  findingSummaryPayloadSchema,
  reportSummaryPayloadSchema,
  policyDecisionSummaryPayloadSchema,
  interventionRequestedSummaryPayloadSchema,
  interventionResolvedSummaryPayloadSchema,
  supportBundlePayloadSchema
]);

export const syncQueueEntrySchema = z
  .object({
    queueEntryId: z.string().min(1),
    queuedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Expected an ISO-compatible date string"
    }),
    attempts: z.number().int().nonnegative(),
    nextAttemptAt: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "Expected an ISO-compatible date string"
      }),
    payload: syncPayloadSchema
  })
  .strict();

export const syncQueueSchema = z
  .object({
    schemaVersion: z.literal(1),
    entries: z.array(syncQueueEntrySchema)
  })
  .strict();

export type SyncPayloadClass = z.infer<typeof syncPayloadClassSchema>;
export type SyncRedactionMode = z.infer<typeof syncRedactionModeSchema>;
export type SyncAgentKey = z.infer<typeof syncAgentKeySchema>;
export type SessionSummaryPayload = z.infer<typeof sessionSummaryPayloadSchema>;
export type FindingSummaryPayload = z.infer<typeof findingSummaryPayloadSchema>;
export type ReportSummaryPayload = z.infer<typeof reportSummaryPayloadSchema>;
export type PolicyDecisionSummaryPayload = z.infer<
  typeof policyDecisionSummaryPayloadSchema
>;
export type InterventionRequestedSummaryPayload = z.infer<
  typeof interventionRequestedSummaryPayloadSchema
>;
export type InterventionResolvedSummaryPayload = z.infer<
  typeof interventionResolvedSummaryPayloadSchema
>;
export type SupportBundlePayload = z.infer<typeof supportBundlePayloadSchema>;
export type SyncPayload = z.infer<typeof syncPayloadSchema>;
export type SyncQueueEntry = z.infer<typeof syncQueueEntrySchema>;
export type SyncQueueFile = z.infer<typeof syncQueueSchema>;

export type BuildSyncPayloadOptions = {
  redactionMode?: SyncRedactionMode;
  destination?: typeof DEFAULT_SYNC_DESTINATION;
  now?: string;
};

export type EnqueueSyncPayloadsOptions = {
  queuePath: string;
  payloads: SyncPayload[];
  now?: string;
};

export type SyncSendResult = {
  ok: boolean;
  remoteContacted: boolean;
  statusCode?: number;
  message?: string;
};

export type SyncClient = {
  send(payloads: SyncPayload[]): Promise<SyncSendResult> | SyncSendResult;
};

export type FlushSyncQueueOptions = {
  queuePath: string;
  client: SyncClient;
  now?: string;
  maxBatchSize?: number;
};

export type FlushSyncQueueResult = {
  attempted: number;
  sent: number;
  failed: number;
  retained: number;
  remoteContacted: boolean;
};

export type MockSyncClientOptions = {
  failTimes?: number;
  statusCode?: number;
};

export function validateSyncPayload(payload: unknown): SyncPayload {
  return syncPayloadSchema.parse(payload);
}

export function validateSyncPayloads(payloads: unknown): SyncPayload[] {
  return z.array(syncPayloadSchema).parse(payloads);
}

export function buildSyncPayloadsFromEvents(
  events: OnPathEvent[],
  options: BuildSyncPayloadOptions = {}
): SyncPayload[] {
  return events.flatMap((event) => {
    const payload = syncPayloadFromEvent(event, options);
    return payload ? [payload] : [];
  });
}

export function syncPayloadFromEvent(
  event: OnPathEvent,
  options: BuildSyncPayloadOptions = {}
): SyncPayload | undefined {
  const createdAt = options.now ?? event.occurredAt;
  const redactionMode = options.redactionMode ?? "strict";
  const destination = options.destination ?? DEFAULT_SYNC_DESTINATION;
  const base = {
    schemaVersion: SYNC_PAYLOAD_SCHEMA_VERSION,
    payloadId: createId("syn"),
    sessionId: event.sessionId,
    createdAt,
    sourceEventId: event.id,
    redactionMode,
    destination,
    rawIncluded: false
  } as const;

  if (event.type === "session.started") {
    return validateSyncPayload({
      ...base,
      payloadClass: "session-summary",
      agentKey: agentKeyForAdapter(event.payload.adapterName),
      adapterNameHash: hashString(event.payload.adapterName),
      startedBy: event.payload.startedBy
    });
  }

  if (event.type === "detector.finding") {
    return validateSyncPayload({
      ...base,
      payloadClass: "finding-summary",
      findingId: event.payload.findingId,
      detectorId: event.payload.detectorId,
      severity: event.payload.severity,
      confidence: event.payload.confidence,
      evidenceEventCount: event.payload.evidenceEventIds.length,
      evidenceEventIdsHash: hashJson(event.payload.evidenceEventIds),
      titleHash: hashString(redactSecrets(event.payload.title)),
      summaryHash: hashString(redactSecrets(event.payload.summary)),
      recoveryPromptHash: event.payload.recoveryPrompt
        ? hashString(redactSecrets(event.payload.recoveryPrompt))
        : undefined,
      attempts: event.payload.attempts,
      elapsedMs: event.payload.elapsedMs,
      commandHash: event.payload.commandHash,
      outputSignature: event.payload.outputSignature,
      filePathHash: event.payload.filePathHash,
      fileChangeCount: event.payload.fileChangeCount,
      inferenceMode: event.payload.inferenceMode,
      remoteContacted: event.payload.remoteContacted,
      deterministicSupportEventIdsHash: event.payload
        .deterministicSupportEventIds
        ? hashJson(event.payload.deterministicSupportEventIds)
        : undefined
    });
  }

  if (event.type === "report.generated") {
    return validateSyncPayload({
      ...base,
      payloadClass: "report-summary",
      reportPathHash: redactPath(event.payload.path),
      summaryHash: hashString(redactSecrets(event.payload.summary))
    });
  }

  if (event.type === "policy.decision") {
    return validateSyncPayload({
      ...base,
      payloadClass: "policy-decision",
      decisionId: event.payload.decisionId,
      ruleId: event.payload.ruleId,
      detectorId: event.payload.detectorId,
      findingId: event.payload.findingId,
      action: event.payload.action,
      policySource: event.payload.policySource,
      severity: event.payload.severity,
      reasonHash: event.payload.reason
        ? hashString(redactSecrets(event.payload.reason))
        : undefined,
      summaryHash: hashString(redactSecrets(event.payload.summary)),
      requireReason: event.payload.requireReason
    });
  }

  if (event.type === "intervention.requested") {
    return validateSyncPayload({
      ...base,
      payloadClass: "intervention-requested",
      mode: event.payload.mode,
      findingId: event.payload.findingId,
      messageHash: hashString(redactSecrets(event.payload.message))
    });
  }

  if (event.type === "intervention.resolved") {
    return validateSyncPayload({
      ...base,
      payloadClass: "intervention-resolved",
      findingId: event.payload.findingId,
      resolution: event.payload.resolution
    });
  }

  return undefined;
}

function agentKeyForAdapter(adapterName: string): SyncAgentKey {
  if (adapterName === "codex-cli") return "codex";
  if (adapterName === "claude-code") return "claude";
  if (adapterName === "cursor-agent") return "cursor";
  if (adapterName === "opencode") return "opencode";
  return "agent";
}

export function buildSupportBundlePayload(input: {
  sessionId: string;
  reason: string;
  includedPayloadIds: string[];
  confirmedAt?: string;
  now?: string;
  redactionMode?: SyncRedactionMode;
}): SupportBundlePayload {
  const confirmedAt =
    input.confirmedAt ?? input.now ?? new Date().toISOString();
  return supportBundlePayloadSchema.parse({
    schemaVersion: SYNC_PAYLOAD_SCHEMA_VERSION,
    payloadId: createId("syn"),
    payloadClass: "support-bundle",
    sessionId: input.sessionId,
    createdAt: input.now ?? confirmedAt,
    redactionMode: input.redactionMode ?? "strict",
    destination: DEFAULT_SYNC_DESTINATION,
    rawIncluded: false,
    supportBundleId: createId("sup"),
    confirmedAt,
    reasonHash: hashString(redactSecrets(input.reason)),
    includedPayloadIds: input.includedPayloadIds,
    explicitSupportConsent: true
  });
}

export function renderSyncPreview(payloads: SyncPayload[]): string {
  const validated = validateSyncPayloads(payloads);
  return `${JSON.stringify(validated, null, 2)}\n`;
}

export function assertNoRawSensitiveSyncFields(payloads: SyncPayload[]): void {
  const text = JSON.stringify(validateSyncPayloads(payloads));
  const forbiddenPatterns = [
    /commandText/i,
    /repeatedCommand/i,
    /failureExcerpt/i,
    /recoveryPrompt(?!Hash)/i,
    /"summary":/i,
    /"title":/i,
    /"path":/i,
    /\/Users\//,
    /src\/[A-Za-z0-9_.-]+/,
    /Expected status/i,
    /api[_-]?key/i
  ];
  for (const pattern of forbiddenPatterns) {
    if (pattern.test(text)) {
      throw new Error(
        `Sync payload contains a forbidden raw field: ${pattern}`
      );
    }
  }
}

export function queueFilePath(queuePath: string): string {
  return path.extname(queuePath) === ".json"
    ? queuePath
    : path.join(queuePath, DEFAULT_SYNC_QUEUE_FILE);
}

export function readSyncQueue(queuePath: string): SyncQueueEntry[] {
  const filePath = queueFilePath(queuePath);
  if (!existsSync(filePath)) {
    return [];
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
  return syncQueueSchema.parse(parsed).entries;
}

export function enqueueSyncPayloads(
  options: EnqueueSyncPayloadsOptions
): SyncQueueEntry[] {
  const now = options.now ?? new Date().toISOString();
  const entries = readSyncQueue(options.queuePath);
  const queued = options.payloads.map((payload) =>
    syncQueueEntrySchema.parse({
      queueEntryId: createId("sqe"),
      queuedAt: now,
      attempts: 0,
      nextAttemptAt: now,
      payload: validateSyncPayload(payload)
    })
  );
  writeSyncQueue(options.queuePath, [...entries, ...queued]);
  return queued;
}

export function clearSyncQueue(queuePath: string): number {
  const entries = readSyncQueue(queuePath);
  const filePath = queueFilePath(queuePath);
  if (existsSync(filePath)) {
    rmSync(filePath, { force: true });
  }
  return entries.length;
}

export async function flushSyncQueue(
  options: FlushSyncQueueOptions
): Promise<FlushSyncQueueResult> {
  const now = options.now ?? new Date().toISOString();
  const entries = readSyncQueue(options.queuePath);
  const dueEntries = entries
    .filter((entry) => Date.parse(entry.nextAttemptAt) <= Date.parse(now))
    .slice(0, options.maxBatchSize ?? entries.length);

  if (dueEntries.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      failed: 0,
      retained: entries.length,
      remoteContacted: false
    };
  }

  const result = await options.client.send(
    dueEntries.map((entry) => entry.payload)
  );
  const dueIds = new Set(dueEntries.map((entry) => entry.queueEntryId));
  let retained: SyncQueueEntry[];

  if (result.ok) {
    retained = entries.filter((entry) => !dueIds.has(entry.queueEntryId));
  } else {
    retained = entries.map((entry) => {
      if (!dueIds.has(entry.queueEntryId)) {
        return entry;
      }
      const attempts = entry.attempts + 1;
      return {
        ...entry,
        attempts,
        nextAttemptAt: nextAttemptAt(now, attempts)
      };
    });
  }

  writeSyncQueue(options.queuePath, retained);
  return {
    attempted: dueEntries.length,
    sent: result.ok ? dueEntries.length : 0,
    failed: result.ok ? 0 : dueEntries.length,
    retained: retained.length,
    remoteContacted: result.remoteContacted
  };
}

export function createMockSyncClient(
  options: MockSyncClientOptions = {}
): SyncClient & { attempts(): number } {
  let attempts = 0;
  return {
    attempts: () => attempts,
    send: () => {
      attempts += 1;
      const shouldFail = attempts <= (options.failTimes ?? 0);
      return {
        ok: !shouldFail,
        remoteContacted: true,
        statusCode: shouldFail ? (options.statusCode ?? 503) : 202,
        message: shouldFail ? "mock sync failure" : "mock sync accepted"
      };
    }
  };
}

export function createSyncQueuedEvent(input: {
  sessionId: string;
  payload: SyncPayload;
  queuePath: string;
  occurredAt?: string;
}) {
  return createEvent({
    sessionId: input.sessionId,
    type: "sync.queued",
    source: "sync",
    occurredAt: input.occurredAt,
    payload: {
      payloadId: input.payload.payloadId,
      payloadClass: input.payload.payloadClass,
      destination: input.payload.destination,
      redactionMode: input.payload.redactionMode,
      remoteContacted: false,
      queuePathHash: redactPath(queueFilePath(input.queuePath))
    }
  });
}

export function createSyncCompletedEvent(input: {
  sessionId: string;
  payload: SyncPayload;
  status: "sent" | "failed" | "skipped";
  remoteContacted: boolean;
  attempts: number;
  occurredAt?: string;
}) {
  return createEvent({
    sessionId: input.sessionId,
    type: "sync.completed",
    source: "sync",
    occurredAt: input.occurredAt,
    payload: {
      payloadId: input.payload.payloadId,
      payloadClass: input.payload.payloadClass,
      destination: input.payload.destination,
      redactionMode: input.payload.redactionMode,
      remoteContacted: input.remoteContacted,
      status: input.status,
      attempts: input.attempts
    }
  });
}

function writeSyncQueue(queuePath: string, entries: SyncQueueEntry[]): void {
  const filePath = queueFilePath(queuePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(
    filePath,
    `${JSON.stringify(syncQueueSchema.parse({ schemaVersion: 1, entries }), null, 2)}\n`,
    "utf8"
  );
}

function nextAttemptAt(now: string, attempts: number): string {
  const delayMs = Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 3_600_000);
  return new Date(Date.parse(now) + delayMs).toISOString();
}
