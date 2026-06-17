import { describe, expect, it } from "vitest";

import {
  createPolicyBundle,
  createPolicyDecisionEvent,
  evaluatePolicyDecision,
  validatePolicy
} from "./index.js";

const finding = {
  findingId: "find_1",
  detectorId: "repeated-failure-output",
  severity: "warning" as const,
  confidence: 0.95,
  evidenceEventIds: ["evt_1"],
  title: "Repeated failure output detected",
  summary: "Same failure repeated.",
  attempts: 4
};

describe("policy engine", () => {
  it("validates policy schemas and rejects command-like fields", () => {
    expect(
      validatePolicy({
        schemaVersion: 1,
        rules: [
          {
            id: "warn-repeated",
            when: { detectorId: "repeated-failure-output" },
            action: "warn"
          }
        ]
      })
    ).toMatchObject({ schemaVersion: 1 });

    expect(() =>
      validatePolicy({
        schemaVersion: 1,
        rules: [
          {
            id: "bad",
            when: { detectorId: "repeated-failure-output" },
            action: "block",
            shell: "rm -rf ."
          }
        ]
      })
    ).toThrow();
  });

  it("uses source precedence before restrictiveness", () => {
    const decision = evaluatePolicyDecision({
      finding,
      policies: [
        createPolicyBundle("team", {
          schemaVersion: 1,
          rules: [
            {
              id: "team-block",
              when: { detectorId: "repeated-failure-output" },
              action: "block"
            }
          ]
        }),
        createPolicyBundle("project", {
          schemaVersion: 1,
          rules: [
            {
              id: "project-pause",
              when: { detectorId: "repeated-failure-output" },
              action: "pause"
            }
          ]
        })
      ]
    });

    expect(decision.action).toBe("pause");
    expect(decision.policySource).toBe("project");
    expect(decision.ruleId).toBe("project-pause");
  });

  it("chooses the more restrictive action within the same source", () => {
    const decision = evaluatePolicyDecision({
      finding,
      policies: [
        createPolicyBundle("project", {
          schemaVersion: 1,
          rules: [
            {
              id: "project-warn",
              when: { severity: "warning" },
              action: "warn"
            },
            {
              id: "project-block",
              when: { minAttempts: 4 },
              action: "block"
            }
          ]
        })
      ]
    });

    expect(decision.action).toBe("block");
    expect(decision.ruleId).toBe("project-block");
  });

  it("requires bypass reasons when configured", () => {
    const policies = [
      createPolicyBundle("project", {
        schemaVersion: 1,
        rules: [
          {
            id: "allow-bypass",
            when: { detectorId: "repeated-failure-output" },
            action: "bypass",
            requireReason: true
          }
        ]
      })
    ];

    expect(() => evaluatePolicyDecision({ finding, policies })).toThrow(
      "requires a bypass reason"
    );
    expect(
      evaluatePolicyDecision({
        finding,
        policies,
        bypassReason: "User is intentionally collecting one more trace."
      })
    ).toMatchObject({
      action: "bypass",
      reason: "User is intentionally collecting one more trace."
    });
  });

  it("creates local policy decision audit events", () => {
    const decision = evaluatePolicyDecision({ finding });
    const event = createPolicyDecisionEvent({
      sessionId: "ses_1",
      decision,
      occurredAt: "2026-06-05T00:00:00.000Z"
    });

    expect(event.type).toBe("policy.decision");
    if (event.type !== "policy.decision") {
      throw new Error("Expected policy.decision event");
    }
    expect(event.source).toBe("policy");
    expect(event.payload.action).toBe("warn");
    expect(event.payload.policySource).toBe("default");
  });
});
