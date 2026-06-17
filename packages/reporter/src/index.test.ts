import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createEvent } from "@onpath/core";

import { generateMarkdownReport, renderMarkdownReport } from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

describe("reporter", () => {
  it("renders finding evidence and recovery prompts", () => {
    const markdown = renderMarkdownReport({
      sessionId: "ses_1",
      cwd: "/tmp/project",
      command: ["pnpm", "test"],
      events: [
        createEvent({
          id: "evt_1",
          sessionId: "ses_1",
          type: "command.started",
          source: "terminal",
          payload: {
            commandText: "pnpm test",
            normalizedCommand: "pnpm test",
            commandHash: "hash"
          }
        })
      ],
      findings: [
        {
          findingId: "find_1",
          detectorId: "repeated-failure-output",
          severity: "warning",
          confidence: 0.95,
          evidenceEventIds: ["evt_1"],
          title: "Repeated failure output detected",
          summary: "Same failure repeated.",
          recoveryPrompt: "Stop editing."
        }
      ],
      reportPath: "/tmp/report.md",
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:01:00.000Z",
      exitCode: 1,
      includeRawLocalData: true
    });

    expect(markdown).toContain("# OnPath Session Report");
    expect(markdown).toContain("Evidence IDs: evt_1");
    expect(markdown).toContain("Stop editing.");
  });

  it("renders semantic finding explanation and inference metadata", () => {
    const markdown = renderMarkdownReport({
      sessionId: "ses_1",
      cwd: "/tmp/project",
      command: ["pnpm", "test"],
      events: [
        createEvent({
          id: "evt_1",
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
      findings: [
        {
          findingId: "find_semantic",
          detectorId: "semantic-loop",
          severity: "warning",
          confidence: 0.88,
          evidenceEventIds: ["evt_1"],
          title: "Semantic stuck loop detected",
          summary: "Session repeats the same auth hypothesis.",
          recoveryPrompt: "Stop and name the repeated assumption.",
          inferenceMode: "local",
          explanation:
            "The session keeps trying command variants for the same auth branch.",
          remoteContacted: false,
          deterministicSupportEventIds: ["find_public", "evt_1"]
        }
      ],
      reportPath: "/tmp/report.md",
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:01:00.000Z",
      exitCode: 1
    });

    expect(markdown).toContain("Semantic inference mode: local");
    expect(markdown).toContain("Remote contacted: no");
    expect(markdown).toContain("same auth branch");
    expect(markdown).toContain("Deterministic support IDs: find_public, evt_1");
  });

  it("redacts local commands, paths, terminal snippets, and prompts by default", () => {
    const markdown = renderMarkdownReport({
      sessionId: "ses_private",
      cwd: "/Users/cristian/private-project",
      command: ["pnpm", "test", "src/auth/session.test.ts"],
      events: [
        createEvent({
          id: "evt_cmd",
          sessionId: "ses_private",
          type: "command.started",
          source: "terminal",
          payload: {
            commandText: "pnpm test src/auth/session.test.ts",
            normalizedCommand: "pnpm test src/auth/session.test.ts",
            commandHash: "cmd_hash_private"
          }
        })
      ],
      findings: [
        {
          findingId: "find_private",
          detectorId: "repeated-failure-output",
          severity: "warning",
          confidence: 0.95,
          evidenceEventIds: ["evt_cmd"],
          title: "Repeated failure output detected",
          summary:
            "Same failure in /Users/cristian/private-project/src/auth/session.test.ts with token=super-secret.",
          recoveryPrompt:
            "Command: pnpm test src/auth/session.test.ts\nFailure: Expected status 401, received 200\nWindows path: C:\\Users\\cristian\\app\\secret.test.ts",
          repeatedCommand: "pnpm test src/auth/session.test.ts",
          failureExcerpt: "Expected status 401, received 200",
          commandHash: "cmd_hash_private"
        }
      ],
      reportPath: "/Users/cristian/private-project/.onpath/reports/ses.md",
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:01:00.000Z",
      exitCode: 1,
      redactPaths: true
    });

    expect(markdown).toContain("Repeated command hash: cmd_hash_private");
    expect(markdown).toContain("Failure excerpt hash:");
    expect(markdown).toContain("Recovery prompt hash:");
    expect(markdown).not.toContain("/Users/cristian/private-project");
    expect(markdown).not.toContain("src/auth/session.test.ts");
    expect(markdown).not.toContain("C:\\Users\\cristian\\app");
    expect(markdown).not.toContain("Expected status 401");
    expect(markdown).not.toContain("super-secret");
  });

  it("renders policy decisions", () => {
    const markdown = renderMarkdownReport({
      sessionId: "ses_1",
      cwd: "/tmp/project",
      command: ["pnpm", "test"],
      events: [
        createEvent({
          id: "evt_policy",
          sessionId: "ses_1",
          type: "policy.decision",
          source: "policy",
          payload: {
            decisionId: "pol_1",
            ruleId: "project-bypass",
            detectorId: "repeated-failure-output",
            findingId: "find_1",
            action: "bypass",
            reason: "Collecting one final trace.",
            policySource: "project",
            severity: "warning",
            summary: "Project policy selected bypass.",
            requireReason: true
          }
        })
      ],
      findings: [],
      reportPath: "/tmp/report.md",
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:01:00.000Z",
      exitCode: 1
    });

    expect(markdown).toContain("## Policy Decisions");
    expect(markdown).toContain("bypass via project/project-bypass");
    expect(markdown).toContain("reasonHash=");
    expect(markdown).not.toContain("Collecting one final trace.");
  });

  it("renders repeated edit finding metadata", () => {
    const markdown = renderMarkdownReport({
      sessionId: "ses_1",
      cwd: "/tmp/project",
      command: ["node", "agent.js"],
      events: [],
      findings: [
        {
          findingId: "find_edit",
          detectorId: "repeated-file-edit",
          severity: "warning",
          confidence: 0.75,
          evidenceEventIds: ["evt_file_1", "evt_file_2"],
          title: "Repeated file edit detected",
          summary: "File changed repeatedly.",
          filePathHash: "file_hash",
          fileChangeCount: 5,
          recoveryPrompt: "Stop editing."
        }
      ],
      reportPath: "/tmp/report.md",
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:01:00.000Z",
      exitCode: 1
    });

    expect(markdown).toContain("File path hash: file_hash");
    expect(markdown).toContain("File change count: 5");
  });

  it("writes a report and returns a report.generated event", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-report-"));
    tempDirs.push(dir);
    const reportPath = path.join(dir, "session.md");
    const result = await generateMarkdownReport({
      sessionId: "ses_1",
      cwd: dir,
      command: ["node", "agent.js"],
      events: [],
      findings: [],
      reportPath,
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:00:01.000Z",
      exitCode: 0,
      redactPaths: true
    });

    expect(readFileSync(reportPath, "utf8")).toContain("OnPath Session Report");
    expect(readFileSync(reportPath, "utf8")).not.toContain(reportPath);
    expect(result.event.type).toBe("report.generated");
    if (result.event.type === "report.generated") {
      expect(result.event.payload.path).toBe(reportPath);
    }
  });
});
