import { describe, expect, it } from "vitest";

import {
  type SyncPayload,
  buildSyncPayloadsFromEvents
} from "@onpath/sync-client";
import { createEvent } from "@onpath/core";

import {
  buildOrganizationAnalytics,
  filterAnalyticsPayloads,
  renderOrganizationAnalytics
} from "./index.js";

describe("organization analytics", () => {
  it("aggregates redacted sync summaries with privacy thresholds", () => {
    const payloads = fixturePayloads();
    const summary = buildOrganizationAnalytics(payloads, {
      privacyThreshold: 2,
      now: "2026-06-05T00:10:00.000Z"
    });

    expect(summary.sessionsMonitored).toMatchObject({
      count: 4,
      suppressed: false
    });
    expect(summary.findingsByDetector).toContainEqual({
      key: "repeated-failure-output",
      count: 2,
      suppressed: false
    });
    expect(summary.findingsByDetector).toContainEqual({
      key: "time-budget-exceeded",
      count: 1,
      suppressed: true
    });
    expect(summary.policyActions).toContainEqual({
      key: "bypass",
      count: 1,
      suppressed: true
    });
    expect(summary.interventionsByAction).toContainEqual({
      key: "block",
      count: 1,
      suppressed: true
    });
    expect(summary.interventionsByAction).toContainEqual({
      key: "warn",
      count: 1,
      suppressed: true
    });
    expect(summary.interventionResolutions).toContainEqual({
      key: "blocked",
      count: 1,
      suppressed: true
    });
    expect(summary.blockedSessions).toMatchObject({
      count: 1,
      suppressed: true
    });
    expect(summary.sessionsSavedByDetector).toContainEqual({
      key: "repeated-failure-output",
      count: 2,
      suppressed: false
    });
    expect(summary.stuckLoopRate).toMatchObject({
      sessionCount: 4,
      stuckSessionCount: 3,
      rate: 0.75,
      suppressed: false
    });
  });

  it("suppresses session-wide rates below the privacy threshold", () => {
    const summary = buildOrganizationAnalytics(fixturePayloads().slice(0, 1), {
      privacyThreshold: 3,
      now: "2026-06-05T00:10:00.000Z"
    });

    expect(summary.sessionsMonitored.suppressed).toBe(true);
    expect(summary.stuckLoopRate.rate).toBeNull();
    expect(summary.stuckLoopRate.suppressed).toBe(true);
  });

  it("applies retention and deletion filters before aggregation", () => {
    const payloads = fixturePayloads();
    const filtered = filterAnalyticsPayloads(payloads, {
      now: "2026-06-05T00:10:00.000Z",
      retentionDays: 1,
      deletedSessionIds: ["ses_2"]
    });
    const summary = buildOrganizationAnalytics(payloads, {
      privacyThreshold: 1,
      now: "2026-06-05T00:10:00.000Z",
      retentionDays: 1,
      deletedSessionIds: ["ses_2"]
    });

    expect(
      filtered.payloads.every((payload) => payload.sessionId !== "ses_2")
    ).toBe(true);
    expect(summary.deletedSessionCount).toBe(1);
    expect(summary.sessionsMonitored.count).toBe(2);
  });

  it("renders aggregates without raw snippets or paths", () => {
    const summary = buildOrganizationAnalytics(fixturePayloads(), {
      privacyThreshold: 2,
      now: "2026-06-05T00:10:00.000Z"
    });
    const rendered = renderOrganizationAnalytics(summary);

    expect(rendered).toContain("repeated-failure-output");
    expect(rendered).not.toContain("Expected status 401");
    expect(rendered).not.toContain("/Users/cristian");
    expect(rendered).not.toContain("src/auth/session.test.ts");
  });
});

function fixturePayloads(): SyncPayload[] {
  return buildSyncPayloadsFromEvents([
    finding("ses_1", "evt_find_1", "repeated-failure-output", "cmd_hash_a", 4),
    finding("ses_2", "evt_find_2", "repeated-failure-output", "cmd_hash_a", 4),
    finding(
      "ses_3",
      "evt_find_3",
      "time-budget-exceeded",
      undefined,
      undefined
    ),
    policy("ses_1", "evt_policy_1", "warn"),
    policy("ses_2", "evt_policy_2", "bypass"),
    interventionRequested("ses_1", "evt_int_req_1", "find_evt_find_1", "warn"),
    interventionResolved(
      "ses_1",
      "evt_int_res_1",
      "find_evt_find_1",
      "continued"
    ),
    interventionRequested("ses_2", "evt_int_req_2", "find_evt_find_2", "block"),
    interventionResolved(
      "ses_2",
      "evt_int_res_2",
      "find_evt_find_2",
      "blocked"
    ),
    report("ses_old", "evt_report_old", "2026-05-01T00:00:00.000Z")
  ]);
}

function finding(
  sessionId: string,
  id: string,
  detectorId: string,
  commandHash: string | undefined,
  attempts: number | undefined
) {
  return createEvent({
    id,
    sessionId,
    occurredAt: "2026-06-05T00:00:00.000Z",
    type: "detector.finding",
    source: "detector",
    payload: {
      findingId: `find_${id}`,
      detectorId,
      severity: "warning",
      confidence: 0.9,
      evidenceEventIds: ["evt_a", "evt_b"],
      title: "Repeated failure output detected",
      summary: "Expected status 401, received 200 in /Users/cristian/app",
      recoveryPrompt: "Open src/auth/session.test.ts",
      attempts,
      elapsedMs: 1000,
      commandHash
    }
  });
}

function policy(sessionId: string, id: string, action: "warn" | "bypass") {
  return createEvent({
    id,
    sessionId,
    occurredAt: "2026-06-05T00:01:00.000Z",
    type: "policy.decision",
    source: "policy",
    payload: {
      decisionId: `pol_${id}`,
      ruleId: "rule",
      detectorId: "repeated-failure-output",
      findingId: "find_1",
      action,
      policySource: "default",
      severity: "warning",
      summary: "Policy selected action.",
      requireReason: false
    }
  });
}

function interventionRequested(
  sessionId: string,
  id: string,
  findingId: string,
  mode: "warn" | "pause" | "block"
) {
  return createEvent({
    id,
    sessionId,
    occurredAt: "2026-06-05T00:01:10.000Z",
    type: "intervention.requested",
    source: "policy",
    payload: {
      mode,
      findingId,
      message: "Policy selected an intervention for /Users/cristian/app."
    }
  });
}

function interventionResolved(
  sessionId: string,
  id: string,
  findingId: string,
  resolution: "accepted" | "bypassed" | "continued" | "blocked"
) {
  return createEvent({
    id,
    sessionId,
    occurredAt: "2026-06-05T00:01:20.000Z",
    type: "intervention.resolved",
    source: "policy",
    payload: {
      findingId,
      resolution
    }
  });
}

function report(sessionId: string, id: string, occurredAt: string) {
  return createEvent({
    id,
    sessionId,
    occurredAt,
    type: "report.generated",
    source: "cli",
    payload: {
      path: "/Users/cristian/app/.onpath/reports/ses.md",
      summary: "1 finding written to report"
    }
  });
}
