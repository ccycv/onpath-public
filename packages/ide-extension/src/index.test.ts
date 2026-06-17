import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createEvent } from "@onpath/core";
import { EventStore } from "@onpath/event-store";

import {
  assertNoIdeExecutionCapabilities,
  buildIdeSnapshot,
  buildIdeSnapshotFromEvents,
  createIdeCapabilityManifest,
  renderIdeSnapshot,
  validateIdeSnapshot
} from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

describe("IDE extension bridge", () => {
  it("builds a read-only offline snapshot from local SQLite and report files", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-ide-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, ".onpath", "events.sqlite");
    const reportsDir = path.join(dir, ".onpath", "reports");
    const reportPath = path.join(reportsDir, "session.md");
    mkdirSync(reportsDir, { recursive: true });
    writeFileSync(
      reportPath,
      [
        "# OnPath Session Report",
        "",
        "Report path is redacted: path#4c4a5f3e",
        "Suggested recovery prompt: inspect the failing branch.",
        ""
      ].join("\n"),
      "utf8"
    );

    const store = new EventStore({ databasePath: dbPath });
    try {
      store.appendEvent(
        createEvent({
          id: "evt_started",
          sessionId: "ses_ide",
          occurredAt: "2026-06-05T00:00:00.000Z",
          type: "session.started",
          source: "cli",
          payload: {
            cwd: "/Users/cristian/private-project",
            command: ["pnpm", "test", "src/auth/session.test.ts"],
            adapterName: "generic",
            startedBy: "run",
            configHash: "cfg"
          }
        })
      );
      store.appendEvent(
        createEvent({
          id: "evt_finding",
          sessionId: "ses_ide",
          occurredAt: "2026-06-05T00:01:00.000Z",
          type: "detector.finding",
          source: "detector",
          payload: {
            findingId: "find_1",
            detectorId: "repeated-failure-output",
            severity: "warning",
            confidence: 0.95,
            evidenceEventIds: ["evt_cmd_1", "evt_cmd_2"],
            title: "Repeated failure output detected",
            summary: "Same failure signature repeated.",
            recoveryPrompt:
              "Stop editing. Explain why this test still returns 200.",
            attempts: 4,
            commandHash: "cmd_hash",
            outputSignature: "out_sig"
          }
        })
      );
      store.appendEvent(
        createEvent({
          id: "evt_report",
          sessionId: "ses_ide",
          occurredAt: "2026-06-05T00:02:00.000Z",
          type: "report.generated",
          source: "cli",
          payload: {
            path: reportPath,
            summary: "1 finding written to report"
          }
        })
      );
      store.appendEvent(
        createEvent({
          id: "evt_ended",
          sessionId: "ses_ide",
          occurredAt: "2026-06-05T00:03:00.000Z",
          type: "session.ended",
          source: "cli",
          payload: {
            exitCode: 1,
            elapsedMs: 12000,
            status: "failed"
          }
        })
      );
    } finally {
      store.close();
    }

    const before = readFileSync(dbPath, "utf8");
    const snapshot = buildIdeSnapshot({
      databasePath: dbPath,
      sessionId: "ses_ide",
      includeReportText: true
    });
    const after = readFileSync(dbPath, "utf8");
    const rendered = renderIdeSnapshot(snapshot);

    expect(before).toEqual(after);
    expect(snapshot.readOnly).toBe(true);
    expect(snapshot.offline).toBe(true);
    expect(snapshot.remoteContacted).toBe(false);
    expect(snapshot.activation.status).toBe("ready");
    expect(snapshot.findings).toHaveLength(1);
    expect(snapshot.findings[0]?.recoveryPrompt).toContain("Stop editing");
    expect(snapshot.reports[0]?.text).toContain("path#4c4a5f3e");
    expect(snapshot.reports[0]?.path).toBeUndefined();
    expect(rendered).not.toContain("/Users/cristian/private-project");
    expect(rendered).not.toContain("src/auth/session.test.ts");
    expect(validateIdeSnapshot(snapshot).session.id).toBe("ses_ide");
  });

  it("can include local report paths only when explicitly requested", () => {
    const reportPath = "/tmp/onpath-report.md";
    const snapshot = buildIdeSnapshotFromEvents({
      session: {
        id: "ses_1",
        startedAt: "2026-06-05T00:00:00.000Z",
        endedAt: null,
        cwd: "/tmp/project",
        command: ["pnpm", "test"],
        adapterName: "generic",
        status: "running"
      },
      events: [],
      reports: [
        {
          id: "rep_1",
          generatedAt: "2026-06-05T00:01:00.000Z",
          path: reportPath
        }
      ],
      includeLocalReportPath: true
    });

    expect(snapshot.reports[0]?.path).toBe(reportPath);
  });

  it("reports missing sessions without creating an execution surface", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-ide-missing-"));
    tempDirs.push(dir);
    const snapshot = buildIdeSnapshot({
      databasePath: path.join(dir, "missing.sqlite"),
      sessionId: "ses_missing"
    });

    expect(snapshot.activation.status).toBe("missing-session");
    expect(snapshot.findings).toEqual([]);
    expect(snapshot.readOnly).toBe(true);
  });

  it("exposes only read-only IDE capabilities", () => {
    const manifest = createIdeCapabilityManifest();

    expect(() => assertNoIdeExecutionCapabilities(manifest)).not.toThrow();
    expect(manifest.readOnly).toBe(true);
    expect(manifest.offline).toBe(true);
    expect(manifest.capabilities).toEqual([
      "read-session",
      "list-findings",
      "read-report",
      "read-recovery-prompt"
    ]);
    expect(manifest.prohibitedCapabilities).toContain("pty-write");
    expect(manifest.prohibitedCapabilities).toContain("shell-execution");
    expect(manifest.prohibitedCapabilities).toContain("remote-execution");
    expect(manifest.prohibitedCapabilities).toContain("default-upload");
    expect(manifest.prohibitedCapabilities).toContain("policy-mutation");
  });
});
