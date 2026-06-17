import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createEvent } from "@onpath/core";

import {
  assertNoRawSensitiveSyncFields,
  buildSyncPayloadsFromEvents,
  clearSyncQueue,
  createMockSyncClient,
  createSyncCompletedEvent,
  createSyncQueuedEvent,
  enqueueSyncPayloads,
  flushSyncQueue,
  readSyncQueue,
  renderSyncPreview,
  validateSyncPayload
} from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

const findingEvent = createEvent({
  id: "evt_find_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:00:00.000Z",
  type: "detector.finding",
  source: "detector",
  payload: {
    findingId: "find_1",
    detectorId: "repeated-failure-output",
    severity: "warning",
    confidence: 0.96,
    evidenceEventIds: ["evt_cmd_1", "evt_cmd_2"],
    title: "Repeated failure output detected",
    summary: "Expected status 401, received 200 in /Users/cristian/app",
    recoveryPrompt:
      "Open src/auth/session.test.ts and C:\\Users\\cristian\\app\\secret.test.ts; inspect api_key=abc123.",
    repeatedCommand: "pnpm test src/auth/session.test.ts",
    failureExcerpt: "Expected status 401, received 200",
    attempts: 4,
    elapsedMs: 12000,
    commandHash: "cmd_hash",
    outputSignature: "out_sig",
    filePathHash: "file_hash",
    fileChangeCount: 5
  }
});

const reportEvent = createEvent({
  id: "evt_report_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:01:00.000Z",
  type: "report.generated",
  source: "cli",
  payload: {
    path: "/Users/cristian/app/.onpath/reports/ses_1.md",
    summary: "2 findings written to a local report"
  }
});

const policyEvent = createEvent({
  id: "evt_policy_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:02:00.000Z",
  type: "policy.decision",
  source: "policy",
  payload: {
    decisionId: "pol_1",
    ruleId: "project-block",
    detectorId: "repeated-failure-output",
    findingId: "find_1",
    action: "block",
    reason: "Need to stop before leaking token=supersecret",
    policySource: "project",
    severity: "warning",
    summary: "Project policy selected block.",
    requireReason: false
  }
});

const interventionRequestedEvent = createEvent({
  id: "evt_intervention_requested_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:02:01.000Z",
  type: "intervention.requested",
  source: "policy",
  payload: {
    mode: "block",
    findingId: "find_1",
    message:
      "Project policy selected block for /Users/cristian/app token=supersecret."
  }
});

const interventionResolvedEvent = createEvent({
  id: "evt_intervention_resolved_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:02:02.000Z",
  type: "intervention.resolved",
  source: "policy",
  payload: {
    findingId: "find_1",
    resolution: "blocked"
  }
});

const sessionStartedEvent = createEvent({
  id: "evt_session_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:00:00.000Z",
  type: "session.started",
  source: "cli",
  payload: {
    cwd: "/Users/cristian/private-app",
    command: ["codex", "--version"],
    adapterName: "codex-cli",
    agentName: "Codex CLI",
    startedBy: "run",
    configHash: "abc"
  }
});

describe("sync payloads", () => {
  it("builds strict summary payloads from local events", () => {
    const payloads = buildSyncPayloadsFromEvents([
      sessionStartedEvent,
      findingEvent,
      reportEvent,
      policyEvent,
      interventionRequestedEvent,
      interventionResolvedEvent
    ]);

    expect(payloads).toHaveLength(6);
    expect(payloads.map((payload) => payload.payloadClass)).toEqual([
      "session-summary",
      "finding-summary",
      "report-summary",
      "policy-decision",
      "intervention-requested",
      "intervention-resolved"
    ]);
    const sessionPayload = payloads[0];
    expect(sessionPayload?.payloadClass).toBe("session-summary");
    if (sessionPayload?.payloadClass !== "session-summary") {
      throw new Error("Expected session summary payload");
    }
    expect(sessionPayload).toMatchObject({
      rawIncluded: false,
      agentKey: "codex",
      startedBy: "run"
    });
    expect(typeof sessionPayload.adapterNameHash).toBe("string");
    expect(payloads[1]).toMatchObject({
      payloadClass: "finding-summary",
      rawIncluded: false,
      evidenceEventCount: 2,
      commandHash: "cmd_hash",
      outputSignature: "out_sig",
      filePathHash: "file_hash",
      fileChangeCount: 5
    });
    expect(() => validateSyncPayload(payloads[0])).not.toThrow();
    expect(() => validateSyncPayload(payloads[1])).not.toThrow();
    expect(payloads[4]).toMatchObject({
      payloadClass: "intervention-requested",
      rawIncluded: false,
      mode: "block",
      findingId: "find_1"
    });
    expect(payloads[5]).toMatchObject({
      payloadClass: "intervention-resolved",
      rawIncluded: false,
      resolution: "blocked",
      findingId: "find_1"
    });
  });

  it("renders the same payloads that would be queued for upload", () => {
    const payloads = buildSyncPayloadsFromEvents([findingEvent]);
    const preview = renderSyncPreview(payloads);

    expect(JSON.parse(preview)).toEqual(payloads);
  });

  it("excludes raw command text, local paths, excerpts, and summaries", () => {
    const payloads = buildSyncPayloadsFromEvents([
      sessionStartedEvent,
      findingEvent,
      reportEvent,
      policyEvent,
      interventionRequestedEvent,
      interventionResolvedEvent
    ]);
    const preview = renderSyncPreview(payloads);

    expect(() => assertNoRawSensitiveSyncFields(payloads)).not.toThrow();
    expect(preview).not.toContain("Expected status 401");
    expect(preview).not.toContain("/Users/cristian/app");
    expect(preview).not.toContain("C:\\Users\\cristian");
    expect(preview).not.toContain("/Users/cristian/private-app");
    expect(preview).not.toContain('"command"');
    expect(preview).not.toContain("codex --version");
    expect(preview).not.toContain("pnpm test src/auth/session.test.ts");
    expect(preview).not.toContain("supersecret");
  });

  it("builds safe generic session summaries for started sessions", () => {
    const payloads = buildSyncPayloadsFromEvents([
      createEvent({
        sessionId: "ses_1",
        type: "session.started",
        source: "cli",
        payload: {
          cwd: "/tmp/project",
          command: ["pnpm", "test"],
          adapterName: "generic",
          startedBy: "run",
          configHash: "abc"
        }
      })
    ]);

    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      payloadClass: "session-summary",
      agentKey: "agent",
      startedBy: "run",
      rawIncluded: false
    });
    expect(JSON.stringify(payloads[0])).not.toContain("/tmp/project");
    expect(JSON.stringify(payloads[0])).not.toContain('"command"');
  });
});

describe("sync queue", () => {
  it("queues payloads offline and lets users clear retained payloads", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-sync-"));
    tempDirs.push(dir);
    const payloads = buildSyncPayloadsFromEvents([findingEvent]);
    const queued = enqueueSyncPayloads({
      queuePath: dir,
      payloads,
      now: "2026-06-05T00:03:00.000Z"
    });

    expect(queued).toHaveLength(1);
    expect(readSyncQueue(dir)).toHaveLength(1);
    expect(clearSyncQueue(dir)).toBe(1);
    expect(readSyncQueue(dir)).toHaveLength(0);
  });

  it("keeps failed payloads with exponential retry metadata", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-sync-"));
    tempDirs.push(dir);
    const payloads = buildSyncPayloadsFromEvents([findingEvent]);
    enqueueSyncPayloads({
      queuePath: dir,
      payloads,
      now: "2026-06-05T00:03:00.000Z"
    });

    const client = createMockSyncClient({ failTimes: 1 });
    const first = await flushSyncQueue({
      queuePath: dir,
      client,
      now: "2026-06-05T00:03:00.000Z"
    });
    const retained = readSyncQueue(dir);

    expect(first).toMatchObject({
      attempted: 1,
      sent: 0,
      failed: 1,
      retained: 1,
      remoteContacted: true
    });
    expect(retained[0]?.attempts).toBe(1);
    expect(retained[0]?.nextAttemptAt).toBe("2026-06-05T00:04:00.000Z");
  });

  it("removes successful payloads without throwing on previous failures", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-sync-"));
    tempDirs.push(dir);
    const payloads = buildSyncPayloadsFromEvents([findingEvent]);
    enqueueSyncPayloads({
      queuePath: dir,
      payloads,
      now: "2026-06-05T00:03:00.000Z"
    });

    const client = createMockSyncClient();
    const result = await flushSyncQueue({
      queuePath: dir,
      client,
      now: "2026-06-05T00:03:00.000Z"
    });

    expect(result).toMatchObject({ attempted: 1, sent: 1, retained: 0 });
    expect(readSyncQueue(dir)).toHaveLength(0);
  });
});

describe("sync audit events", () => {
  it("creates local sync queued and completed events", () => {
    const payload = buildSyncPayloadsFromEvents([findingEvent])[0];
    if (!payload) {
      throw new Error("Expected payload");
    }

    const queued = createSyncQueuedEvent({
      sessionId: "ses_1",
      payload,
      queuePath: "/Users/cristian/app/.onpath/sync"
    });
    const completed = createSyncCompletedEvent({
      sessionId: "ses_1",
      payload,
      status: "failed",
      remoteContacted: true,
      attempts: 1
    });

    expect(queued.type).toBe("sync.queued");
    expect(completed.type).toBe("sync.completed");
    if (queued.type !== "sync.queued" || completed.type !== "sync.completed") {
      throw new Error("Expected sync events");
    }
    expect(queued.payload.remoteContacted).toBe(false);
    expect(queued.payload).not.toHaveProperty("queuePath");
    expect(completed.payload.status).toBe("failed");
  });
});
