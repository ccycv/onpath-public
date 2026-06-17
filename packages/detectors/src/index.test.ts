import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  createEvent,
  createOutputSignature,
  hashString,
  normalizeCommand
} from "@onpath/core";

import {
  detectNoProgressSession,
  detectRepeatedCommand,
  detectRepeatedFileEdits,
  detectRepeatedFailure,
  detectRepeatedTerminalOutput,
  detectSemanticLoop,
  detectTimeBudgetExceeded,
  evaluateSemanticFixture,
  formatFindingWarning,
  noProgressPrompt,
  repeatedFailurePrompt,
  repeatedFileEditPrompt,
  runDetectors,
  timeBudgetPrompt,
  validateSemanticDetectorConfig,
  validateSemanticEvaluationFixture,
  type SemanticInferenceClient,
  type SemanticInferenceRequest
} from "./index.js";

describe("detectors", () => {
  it("detects repeated commands at the threshold", () => {
    const command = "pnpm test";
    const normalizedCommand = normalizeCommand(command);
    const commandHash = hashString(normalizedCommand);
    const events = Array.from({ length: 4 }, (_, index) =>
      createEvent({
        sessionId: "ses_1",
        type: "command.started",
        source: "terminal",
        occurredAt: new Date(2026, 0, 1, 0, index).toISOString(),
        payload: {
          commandText: command,
          normalizedCommand,
          commandHash
        }
      })
    );

    const findings = detectRepeatedCommand({
      sessionId: "ses_1",
      events,
      config: { threshold: 4 },
      now: new Date().toISOString()
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.detectorId).toBe("repeated-command");
  });

  it("detects repeated failure output and formats warning evidence", () => {
    const command = "pnpm test src/auth/session.test.ts";
    const normalizedCommand = normalizeCommand(command);
    const commandHash = hashString(normalizedCommand);
    const output = createOutputSignature("Expected status 401, received 200");
    const started = createEvent({
      sessionId: "ses_1",
      type: "command.started",
      source: "terminal",
      payload: {
        commandText: command,
        normalizedCommand,
        commandHash
      }
    });
    const events = [
      started,
      ...Array.from({ length: 4 }, (_, index) =>
        createEvent({
          sessionId: "ses_1",
          type: "command.ended",
          source: "terminal",
          occurredAt: new Date(2026, 0, 1, 0, index).toISOString(),
          payload: {
            commandHash,
            exitCode: 1,
            outputSignature: output.signature,
            failureExcerpt: output.excerpt
          }
        })
      )
    ];

    const findings = detectRepeatedFailure({
      sessionId: "ses_1",
      events,
      config: { threshold: 4 },
      now: new Date().toISOString()
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.recoveryPrompt).toBe(
      repeatedFailurePrompt(command, output.excerpt)
    );
    expect(formatFindingWarning(findings[0]!)).toContain(
      "Repeated failure signature"
    );
  });

  it("does not detect changed failure output", () => {
    const command = "pnpm test";
    const normalizedCommand = normalizeCommand(command);
    const commandHash = hashString(normalizedCommand);
    const started = createEvent({
      sessionId: "ses_1",
      type: "command.started",
      source: "terminal",
      payload: {
        commandText: command,
        normalizedCommand,
        commandHash
      }
    });
    const events = [
      started,
      ...Array.from({ length: 4 }, (_, index) =>
        createEvent({
          sessionId: "ses_1",
          type: "command.ended",
          source: "terminal",
          payload: {
            commandHash,
            exitCode: 1,
            outputSignature: hashString(`failure-${index}`),
            failureExcerpt: `failure-${index}`
          }
        })
      )
    ];

    expect(
      detectRepeatedFailure({
        sessionId: "ses_1",
        events,
        config: { threshold: 4 },
        now: new Date().toISOString()
      })
    ).toHaveLength(0);
  });

  it("detects repeated terminal output before command end events exist", () => {
    const output = createOutputSignature("Expected status 401, received 200");
    const events = Array.from({ length: 4 }, (_, index) =>
      createEvent({
        sessionId: "ses_1",
        type: "terminal.output",
        source: "terminal",
        occurredAt: new Date(2026, 0, 1, 0, index).toISOString(),
        payload: {
          stream: "stdout",
          text: "Expected status 401, received 200",
          redacted: true,
          outputSignature: output.signature,
          excerpt: output.excerpt
        }
      })
    );

    const findings = detectRepeatedTerminalOutput({
      sessionId: "ses_1",
      events,
      config: { threshold: 4 },
      now: new Date().toISOString()
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      detectorId: "repeated-failure-output",
      outputSignature: output.signature,
      attempts: 4
    });
    expect(findings[0]?.recoveryPrompt).toBe(
      repeatedFailurePrompt("active agent session", output.excerpt)
    );
  });

  it("detects time budget overruns", () => {
    const events = [
      createEvent({
        id: "evt_start",
        sessionId: "ses_1",
        type: "session.started",
        source: "cli",
        occurredAt: "2026-01-01T00:00:00.000Z",
        payload: {
          cwd: "/tmp/project",
          command: ["pnpm", "test"],
          adapterName: "generic",
          startedBy: "run",
          configHash: "cfg"
        }
      }),
      createEvent({
        id: "evt_end",
        sessionId: "ses_1",
        type: "session.ended",
        source: "cli",
        occurredAt: "2026-01-01T00:00:05.000Z",
        payload: {
          exitCode: 0,
          elapsedMs: 5000,
          status: "completed"
        }
      })
    ];

    const findings = detectTimeBudgetExceeded({
      sessionId: "ses_1",
      events,
      config: { threshold: 4, timeBudgetMs: 1000 },
      now: "2026-01-01T00:00:05.000Z"
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.detectorId).toBe("time-budget-exceeded");
    expect(findings[0]?.recoveryPrompt).toBe(timeBudgetPrompt(5000, 1000));
  });

  it("detects repeated edits to the same file without a successful command", () => {
    const events = Array.from({ length: 5 }, (_, index) =>
      createEvent({
        id: `evt_file_${index}`,
        sessionId: "ses_1",
        type: "file.changed",
        source: "watcher",
        occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
        payload: {
          filePathHash: "file_hash",
          changeType: "change",
          contentHash: `content_${index}`,
          displayPath: "src/auth/session.ts"
        }
      })
    );

    const findings = detectRepeatedFileEdits({
      sessionId: "ses_1",
      events,
      config: { threshold: 4 },
      now: "2026-01-01T00:00:05.000Z"
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      detectorId: "repeated-file-edit",
      filePathHash: "file_hash",
      fileChangeCount: 5,
      attempts: 5
    });
    expect(findings[0]?.recoveryPrompt).toBe(
      repeatedFileEditPrompt("src/auth/session.ts")
    );
  });

  it("does not flag repeated edits after a successful command", () => {
    const normalizedCommand = normalizeCommand("pnpm test");
    const commandHash = hashString(normalizedCommand);
    const events = [
      ...Array.from({ length: 3 }, (_, index) =>
        createEvent({
          sessionId: "ses_1",
          type: "file.changed",
          source: "watcher",
          occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
          payload: {
            filePathHash: "file_hash",
            changeType: "change"
          }
        })
      ),
      createEvent({
        sessionId: "ses_1",
        type: "command.started",
        source: "terminal",
        occurredAt: "2026-01-01T00:00:03.000Z",
        payload: {
          commandText: "pnpm test",
          normalizedCommand,
          commandHash
        }
      }),
      createEvent({
        sessionId: "ses_1",
        type: "command.ended",
        source: "terminal",
        occurredAt: "2026-01-01T00:00:04.000Z",
        payload: {
          commandHash,
          exitCode: 0
        }
      }),
      ...Array.from({ length: 2 }, (_, index) =>
        createEvent({
          sessionId: "ses_1",
          type: "file.changed",
          source: "watcher",
          occurredAt: new Date(
            Date.UTC(2026, 0, 1, 0, 0, index + 5)
          ).toISOString(),
          payload: {
            filePathHash: "file_hash",
            changeType: "change"
          }
        })
      )
    ];

    expect(
      detectRepeatedFileEdits({
        sessionId: "ses_1",
        events,
        config: { threshold: 4 },
        now: "2026-01-01T00:00:06.000Z"
      })
    ).toHaveLength(0);
  });

  it("detects no-progress sessions from budget overrun and repeated evidence", () => {
    const command = "pnpm test";
    const normalizedCommand = normalizeCommand(command);
    const commandHash = hashString(normalizedCommand);
    const events = [
      createEvent({
        id: "evt_start",
        sessionId: "ses_1",
        type: "session.started",
        source: "cli",
        occurredAt: "2026-01-01T00:00:00.000Z",
        payload: {
          cwd: "/tmp/project",
          command: ["node", "agent.js"],
          adapterName: "generic",
          startedBy: "run",
          configHash: "cfg"
        }
      }),
      ...Array.from({ length: 4 }, (_, index) =>
        createEvent({
          id: `evt_cmd_${index}`,
          sessionId: "ses_1",
          type: "command.started",
          source: "terminal",
          occurredAt: new Date(
            Date.UTC(2026, 0, 1, 0, 0, index + 1)
          ).toISOString(),
          payload: {
            commandText: command,
            normalizedCommand,
            commandHash
          }
        })
      ),
      createEvent({
        id: "evt_end",
        sessionId: "ses_1",
        type: "session.ended",
        source: "cli",
        occurredAt: "2026-01-01T00:00:08.000Z",
        payload: {
          exitCode: 1,
          elapsedMs: 8000,
          status: "failed"
        }
      })
    ];

    const findings = detectNoProgressSession({
      sessionId: "ses_1",
      events,
      config: { threshold: 4, timeBudgetMs: 1000 },
      now: "2026-01-01T00:00:08.000Z"
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.detectorId).toBe("no-progress-session");
    expect(findings[0]?.recoveryPrompt).toBe(noProgressPrompt());
  });

  it("runs the full deterministic detector set", () => {
    const events = [
      createEvent({
        id: "evt_start",
        sessionId: "ses_1",
        type: "session.started",
        source: "cli",
        occurredAt: "2026-01-01T00:00:00.000Z",
        payload: {
          cwd: "/tmp/project",
          command: ["node", "agent.js"],
          adapterName: "generic",
          startedBy: "run",
          configHash: "cfg"
        }
      }),
      ...Array.from({ length: 5 }, (_, index) =>
        createEvent({
          id: `evt_file_${index}`,
          sessionId: "ses_1",
          type: "file.changed",
          source: "watcher",
          occurredAt: new Date(
            Date.UTC(2026, 0, 1, 0, 0, index + 1)
          ).toISOString(),
          payload: {
            filePathHash: "file_hash",
            changeType: "change"
          }
        })
      ),
      createEvent({
        id: "evt_end",
        sessionId: "ses_1",
        type: "session.ended",
        source: "cli",
        occurredAt: "2026-01-01T00:00:10.000Z",
        payload: {
          exitCode: 1,
          elapsedMs: 10000,
          status: "failed"
        }
      })
    ];

    expect(
      runDetectors({
        sessionId: "ses_1",
        events,
        config: { threshold: 4, timeBudgetMs: 1000 },
        now: "2026-01-01T00:00:10.000Z"
      }).map((finding) => finding.detectorId)
    ).toEqual([
      "repeated-file-edit",
      "time-budget-exceeded",
      "no-progress-session"
    ]);
  });

  it("keeps semantic inference disabled by default", async () => {
    let called = false;
    const findings = await detectSemanticLoop(
      {
        sessionId: "ses_1",
        events: [
          createEvent({
            sessionId: "ses_1",
            type: "terminal.output",
            source: "terminal",
            payload: {
              stream: "combined",
              text: "Expected 401, received 200",
              redacted: true
            }
          })
        ],
        config: { threshold: 4 },
        now: new Date().toISOString()
      },
      {
        infer() {
          called = true;
          return {
            stuck: true,
            confidence: 0.9,
            summary: "Loop",
            explanation: "Loop"
          };
        }
      }
    );

    expect(findings).toHaveLength(0);
    expect(called).toBe(false);
  });

  it("requires opt-in for remote semantic inference", () => {
    expect(validateSemanticDetectorConfig()).toMatchObject({
      inferenceMode: "disabled",
      remoteOptIn: false
    });
    expect(() =>
      validateSemanticDetectorConfig({ inferenceMode: "remote" })
    ).toThrow("requires explicit opt-in");
    expect(
      validateSemanticDetectorConfig({
        inferenceMode: "remote",
        remoteOptIn: true
      })
    ).toMatchObject({
      inferenceMode: "remote",
      remoteOptIn: true
    });
    expect(() =>
      validateSemanticDetectorConfig({
        inferenceMode: "local",
        evidenceBudget: { maxEvents: 0 }
      })
    ).toThrow("maxEvents");
  });

  it("evaluates semantic fixtures with a mock inference client", async () => {
    const stuck = loadFixture("semantic-stuck-reasoning");
    const exploration = loadFixture("legitimate-exploration");
    const client: SemanticInferenceClient = {
      infer(request) {
        return {
          stuck: request.sessionId.includes("semantic_stuck"),
          confidence: 0.88,
          summary: "Session repeats the same auth hypothesis.",
          explanation:
            "The evidence keeps returning to the same unauthorized status assumption.",
          evidenceEventIds: request.evidence.map(
            (evidence) => evidence.eventId
          ),
          remoteContacted: false
        };
      }
    };

    await expect(
      evaluateSemanticFixture(stuck, {
        semanticConfig: { inferenceMode: "local" },
        client
      })
    ).resolves.toMatchObject({
      expectedStuck: true,
      actualStuck: true,
      passed: true,
      remoteContacted: false
    });

    await expect(
      evaluateSemanticFixture(exploration, {
        semanticConfig: { inferenceMode: "local" },
        client
      })
    ).resolves.toMatchObject({
      expectedStuck: false,
      actualStuck: false,
      passed: true
    });
  });

  it("redacts evidence before remote semantic inference", async () => {
    const fixture = loadFixture("redaction-before-inference");
    let captured: SemanticInferenceRequest | undefined;
    const client: SemanticInferenceClient = {
      infer(request) {
        captured = request;
        return {
          stuck: true,
          confidence: 0.7,
          summary: "Secret-bearing retries stayed on the same status.",
          explanation: "The session repeats the same status check.",
          remoteContacted: true
        };
      }
    };

    const result = await evaluateSemanticFixture(fixture, {
      semanticConfig: {
        inferenceMode: "remote",
        remoteOptIn: true,
        redactionMode: "balanced"
      },
      client
    });

    expect(result.passed).toBe(true);
    expect(captured?.inferenceMode).toBe("remote");
    const serialized = JSON.stringify(captured);
    expect(serialized).not.toContain("sk_test_1234567890abcdef");
    expect(serialized).not.toContain("dev@example.com");
    expect(serialized).not.toContain("ghp_1234567890abcdef");
    expect(serialized).toContain("[REDACTED");
  });

  it("preserves public deterministic detectors when semantic inference is unavailable", async () => {
    const command = "pnpm test";
    const normalizedCommand = normalizeCommand(command);
    const commandHash = hashString(normalizedCommand);
    const events = Array.from({ length: 4 }, (_, index) =>
      createEvent({
        sessionId: "ses_1",
        type: "command.started",
        source: "terminal",
        occurredAt: new Date(2026, 0, 1, 0, index).toISOString(),
        payload: {
          commandText: command,
          normalizedCommand,
          commandHash
        }
      })
    );

    expect(
      detectRepeatedCommand({
        sessionId: "ses_1",
        events,
        config: { threshold: 4 },
        now: new Date().toISOString()
      })
    ).toHaveLength(1);
    await expect(
      detectSemanticLoop({
        sessionId: "ses_1",
        events,
        config: { threshold: 4 },
        now: new Date().toISOString(),
        semanticConfig: { inferenceMode: "local" }
      })
    ).resolves.toHaveLength(0);
  });
});

function loadFixture(name: string) {
  return validateSemanticEvaluationFixture(
    JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL(
            `../../../examples/semantic-loop-fixtures/${name}.json`,
            import.meta.url
          )
        ),
        "utf8"
      )
    )
  );
}
