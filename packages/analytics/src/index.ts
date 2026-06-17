import { z } from "zod";

import {
  type FindingSummaryPayload,
  type InterventionRequestedSummaryPayload,
  type InterventionResolvedSummaryPayload,
  type PolicyDecisionSummaryPayload,
  type SyncPayload,
  validateSyncPayloads
} from "@onpath/sync-client";

export const ANALYTICS_SCHEMA_VERSION = 1;
export const DEFAULT_PRIVACY_THRESHOLD = 3;

export const analyticsMetricSchema = z
  .object({
    key: z.string().min(1),
    count: z.number().int().nonnegative(),
    suppressed: z.boolean()
  })
  .strict();

export const analyticsRepeatedCommandMetricSchema = analyticsMetricSchema
  .extend({
    commandHash: z.string().min(1),
    attempts: z.number().int().nonnegative()
  })
  .strict();

export const organizationAnalyticsSummarySchema = z
  .object({
    schemaVersion: z.literal(ANALYTICS_SCHEMA_VERSION),
    generatedAt: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "Expected an ISO-compatible date string"
      }),
    privacyThreshold: z.number().int().positive(),
    sourcePayloadCount: z.number().int().nonnegative(),
    retainedPayloadCount: z.number().int().nonnegative(),
    deletedSessionCount: z.number().int().nonnegative(),
    retentionDays: z.number().int().positive().optional(),
    sessionsMonitored: analyticsMetricSchema,
    findingsByDetector: z.array(analyticsMetricSchema),
    findingsBySeverity: z.array(analyticsMetricSchema),
    repeatedCommandFamilies: z.array(analyticsRepeatedCommandMetricSchema),
    policyActions: z.array(analyticsMetricSchema),
    interventionsByAction: z.array(analyticsMetricSchema),
    interventionResolutions: z.array(analyticsMetricSchema),
    blockedSessions: analyticsMetricSchema,
    sessionsSavedByDetector: z.array(analyticsMetricSchema),
    stuckLoopRate: z
      .object({
        sessionCount: z.number().int().nonnegative(),
        stuckSessionCount: z.number().int().nonnegative(),
        rate: z.number().min(0).max(1).nullable(),
        suppressed: z.boolean()
      })
      .strict()
  })
  .strict();

export type AnalyticsMetric = z.infer<typeof analyticsMetricSchema>;
export type AnalyticsRepeatedCommandMetric = z.infer<
  typeof analyticsRepeatedCommandMetricSchema
>;
export type OrganizationAnalyticsSummary = z.infer<
  typeof organizationAnalyticsSummarySchema
>;

export type BuildOrganizationAnalyticsOptions = {
  privacyThreshold?: number;
  now?: string;
  retentionDays?: number;
  deletedSessionIds?: string[];
};

export function buildOrganizationAnalytics(
  payloads: SyncPayload[],
  options: BuildOrganizationAnalyticsOptions = {}
): OrganizationAnalyticsSummary {
  const validated = validateSyncPayloads(payloads);
  const privacyThreshold =
    options.privacyThreshold ?? DEFAULT_PRIVACY_THRESHOLD;
  if (!Number.isInteger(privacyThreshold) || privacyThreshold < 1) {
    throw new Error("privacyThreshold must be a positive integer.");
  }

  const filtered = filterAnalyticsPayloads(validated, options);
  const findingPayloads = filtered.payloads.filter(
    (payload): payload is FindingSummaryPayload =>
      payload.payloadClass === "finding-summary"
  );
  const policyPayloads = filtered.payloads.filter(
    (payload): payload is PolicyDecisionSummaryPayload =>
      payload.payloadClass === "policy-decision"
  );
  const interventionRequestedPayloads = filtered.payloads.filter(
    (payload): payload is InterventionRequestedSummaryPayload =>
      payload.payloadClass === "intervention-requested"
  );
  const interventionResolvedPayloads = filtered.payloads.filter(
    (payload): payload is InterventionResolvedSummaryPayload =>
      payload.payloadClass === "intervention-resolved"
  );
  const findingsById = findingIndex(findingPayloads);
  const sessionIds = new Set(
    filtered.payloads.map((payload) => payload.sessionId)
  );
  const stuckSessionIds = new Set(
    findingPayloads
      .filter((payload) => isStuckLoopDetector(payload.detectorId))
      .map((payload) => payload.sessionId)
  );

  return organizationAnalyticsSummarySchema.parse({
    schemaVersion: ANALYTICS_SCHEMA_VERSION,
    generatedAt: options.now ?? new Date().toISOString(),
    privacyThreshold,
    sourcePayloadCount: validated.length,
    retainedPayloadCount: filtered.payloads.length,
    deletedSessionCount: filtered.deletedSessionCount,
    retentionDays: options.retentionDays,
    sessionsMonitored: metric(
      "sessions-monitored",
      sessionIds.size,
      privacyThreshold
    ),
    findingsByDetector: metricsFromCounts(
      countBy(findingPayloads, (payload) => payload.detectorId),
      privacyThreshold
    ),
    findingsBySeverity: metricsFromCounts(
      countBy(findingPayloads, (payload) => payload.severity),
      privacyThreshold
    ),
    repeatedCommandFamilies: repeatedCommandMetrics(
      findingPayloads,
      privacyThreshold
    ),
    policyActions: metricsFromCounts(
      countBy(policyPayloads, (payload) => payload.action),
      privacyThreshold
    ),
    interventionsByAction: metricsFromCounts(
      countBy(interventionRequestedPayloads, (payload) => payload.mode),
      privacyThreshold
    ),
    interventionResolutions: metricsFromCounts(
      countBy(interventionResolvedPayloads, (payload) => payload.resolution),
      privacyThreshold
    ),
    blockedSessions: metric(
      "blocked-sessions",
      blockedSessionCount(
        interventionRequestedPayloads,
        interventionResolvedPayloads
      ),
      privacyThreshold
    ),
    sessionsSavedByDetector: metricsFromCounts(
      sessionsSavedByDetector(
        interventionRequestedPayloads,
        interventionResolvedPayloads,
        findingsById
      ),
      privacyThreshold
    ),
    stuckLoopRate: {
      sessionCount: sessionIds.size,
      stuckSessionCount: stuckSessionIds.size,
      rate:
        sessionIds.size >= privacyThreshold
          ? stuckSessionIds.size / sessionIds.size
          : null,
      suppressed: sessionIds.size < privacyThreshold
    }
  });
}

function findingIndex(
  findings: FindingSummaryPayload[]
): Map<string, FindingSummaryPayload> {
  const index = new Map<string, FindingSummaryPayload>();
  for (const finding of findings) {
    index.set(`${finding.sessionId}:${finding.findingId}`, finding);
  }
  return index;
}

function blockedSessionCount(
  requested: InterventionRequestedSummaryPayload[],
  resolved: InterventionResolvedSummaryPayload[]
): number {
  const blocked = new Set<string>();
  for (const payload of requested) {
    if (payload.mode === "block") {
      blocked.add(payload.sessionId);
    }
  }
  for (const payload of resolved) {
    if (payload.resolution === "blocked") {
      blocked.add(payload.sessionId);
    }
  }
  return blocked.size;
}

function sessionsSavedByDetector(
  requested: InterventionRequestedSummaryPayload[],
  resolved: InterventionResolvedSummaryPayload[],
  findingsById: Map<string, FindingSummaryPayload>
): Map<string, number> {
  const sessionsByDetector = new Map<string, Set<string>>();
  const actionable = [
    ...requested.filter(
      (payload) =>
        payload.mode === "warn" ||
        payload.mode === "pause" ||
        payload.mode === "block"
    ),
    ...resolved.filter(
      (payload) =>
        payload.resolution === "continued" || payload.resolution === "blocked"
    )
  ];

  for (const payload of actionable) {
    const finding = findingsById.get(
      `${payload.sessionId}:${payload.findingId}`
    );
    if (!finding) {
      continue;
    }
    const sessions =
      sessionsByDetector.get(finding.detectorId) ?? new Set<string>();
    sessions.add(payload.sessionId);
    sessionsByDetector.set(finding.detectorId, sessions);
  }

  const counts = new Map<string, number>();
  for (const [detectorId, sessions] of sessionsByDetector) {
    counts.set(detectorId, sessions.size);
  }
  return counts;
}

export function filterAnalyticsPayloads(
  payloads: SyncPayload[],
  options: Pick<
    BuildOrganizationAnalyticsOptions,
    "now" | "retentionDays" | "deletedSessionIds"
  > = {}
): { payloads: SyncPayload[]; deletedSessionCount: number } {
  const deleted = new Set(options.deletedSessionIds ?? []);
  const now = Date.parse(options.now ?? new Date().toISOString());
  const retentionMs =
    options.retentionDays !== undefined
      ? options.retentionDays * 24 * 60 * 60 * 1000
      : undefined;

  const filtered = payloads.filter((payload) => {
    if (deleted.has(payload.sessionId)) {
      return false;
    }
    if (retentionMs === undefined) {
      return true;
    }
    return now - Date.parse(payload.createdAt) <= retentionMs;
  });

  return {
    payloads: filtered,
    deletedSessionCount: deleted.size
  };
}

export function renderOrganizationAnalytics(
  summary: OrganizationAnalyticsSummary
): string {
  return `${JSON.stringify(organizationAnalyticsSummarySchema.parse(summary), null, 2)}\n`;
}

function metric(
  key: string,
  count: number,
  privacyThreshold: number
): AnalyticsMetric {
  return {
    key,
    count,
    suppressed: count < privacyThreshold
  };
}

function metricsFromCounts(
  counts: Map<string, number>,
  privacyThreshold: number
): AnalyticsMetric[] {
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, count]) => metric(key, count, privacyThreshold));
}

function repeatedCommandMetrics(
  findings: FindingSummaryPayload[],
  privacyThreshold: number
): AnalyticsRepeatedCommandMetric[] {
  const groups = new Map<string, { count: number; attempts: number }>();
  for (const finding of findings) {
    if (!finding.commandHash || finding.attempts === undefined) {
      continue;
    }
    const group = groups.get(finding.commandHash) ?? { count: 0, attempts: 0 };
    group.count += 1;
    group.attempts += finding.attempts;
    groups.set(finding.commandHash, group);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([commandHash, group]) => ({
      key: commandHash,
      commandHash,
      count: group.count,
      attempts: group.attempts,
      suppressed: group.count < privacyThreshold
    }));
}

function countBy<T>(
  items: T[],
  keyFn: (item: T) => string
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = keyFn(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function isStuckLoopDetector(detectorId: string): boolean {
  return [
    "repeated-command",
    "repeated-failure-output",
    "repeated-file-edit",
    "no-progress-session",
    "time-budget-exceeded",
    "semantic-loop"
  ].includes(detectorId);
}
