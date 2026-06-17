import { describe, expect, it } from "vitest";

import {
  createEvent,
  createOutputSignature,
  hashString,
  normalizeCommand,
  normalizeOutput,
  redactPathLikeText,
  redactSecrets,
  redactSensitiveText,
  validateEvent
} from "./index.js";

describe("event schemas", () => {
  it("validates a session started event", () => {
    const event = createEvent({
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
    });

    expect(validateEvent(event).type).toBe("session.started");
    expect(event.version).toBe(1);
  });

  it("rejects invalid payloads", () => {
    expect(() =>
      validateEvent({
        id: "evt_bad",
        sessionId: "ses_1",
        type: "command.started",
        occurredAt: new Date().toISOString(),
        source: "terminal",
        version: 1,
        payload: {
          commandText: ""
        }
      })
    ).toThrow();
  });

  it("validates policy decision audit events", () => {
    const event = createEvent({
      id: "evt_policy",
      sessionId: "ses_1",
      type: "policy.decision",
      source: "policy",
      payload: {
        decisionId: "pol_1",
        ruleId: "project-block",
        detectorId: "repeated-failure-output",
        findingId: "find_1",
        action: "block",
        policySource: "project",
        severity: "warning",
        summary: "Project policy selected block.",
        requireReason: false
      }
    });

    expect(validateEvent(event).type).toBe("policy.decision");
  });

  it("validates opt-in sync audit events", () => {
    const queued = createEvent({
      id: "evt_sync_queued",
      sessionId: "ses_1",
      type: "sync.queued",
      source: "sync",
      payload: {
        payloadId: "syn_1",
        payloadClass: "session-summary",
        destination: "official-cloud",
        redactionMode: "strict",
        remoteContacted: false,
        queuePathHash: "abc123"
      }
    });
    const completed = createEvent({
      id: "evt_sync_completed",
      sessionId: "ses_1",
      type: "sync.completed",
      source: "sync",
      payload: {
        payloadId: "syn_1",
        payloadClass: "session-summary",
        destination: "official-cloud",
        redactionMode: "strict",
        remoteContacted: true,
        status: "failed",
        attempts: 1
      }
    });

    expect(validateEvent(queued).type).toBe("sync.queued");
    expect(validateEvent(completed).type).toBe("sync.completed");
  });

  it("validates detector findings with file-change metadata", () => {
    const event = createEvent({
      id: "evt_find_edit",
      sessionId: "ses_1",
      type: "detector.finding",
      source: "detector",
      payload: {
        findingId: "find_edit",
        detectorId: "repeated-file-edit",
        severity: "warning",
        confidence: 0.75,
        evidenceEventIds: ["evt_file_1", "evt_file_2"],
        title: "Repeated file edit detected",
        summary: "File changed repeatedly.",
        filePathHash: "file_hash",
        fileChangeCount: 5
      }
    });

    expect(validateEvent(event).type).toBe("detector.finding");
  });
});

describe("normalization and redaction", () => {
  it("normalizes commands", () => {
    expect(normalizeCommand(["pnpm", "test", " src/a.test.ts "])).toBe(
      "pnpm test src/a.test.ts"
    );
  });

  it("redacts common secrets", () => {
    expect(redactSecrets("api_key=abc123456 token: secretvalue")).toContain(
      "[REDACTED]"
    );
  });

  it("redacts Unix, Windows, and path-like command fragments", () => {
    const text = [
      "/Users/cristian/private-project/src/auth/session.test.ts",
      "C:\\Users\\cristian\\private-project\\src\\auth\\session.test.ts",
      "pnpm test src/auth/session.test.ts",
      "api_key=abc123456"
    ].join("\n");
    const redactedPaths = redactPathLikeText(text);
    const redactedSensitive = redactSensitiveText(text);

    expect(redactedPaths).not.toContain("/Users/cristian");
    expect(redactedPaths).not.toContain("C:\\Users\\cristian");
    expect(redactedPaths).not.toContain("src/auth/session.test.ts");
    expect(redactedSensitive).not.toContain("abc123456");
    expect(redactedSensitive).toContain("[REDACTED]");
  });

  it("normalizes output and hashes stable signatures", () => {
    const output =
      "\u001b[31mFAIL\u001b[0m auth.test.ts\nExpected status 401, received 200\n";
    const normalized = normalizeOutput(output);
    const signature = createOutputSignature(output);

    expect(normalized).toContain("Expected status 401");
    expect(signature.signature).toBe(hashString(signature.normalized));
    expect(signature.excerpt).toContain("Expected status");
  });
});
