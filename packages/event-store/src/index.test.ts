import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  createEvent,
  createId,
  hashString,
  normalizeCommand
} from "@onpath/core";

import { EventStore } from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

function createStore(): EventStore {
  const dir = mkdtempSync(path.join(tmpdir(), "onpath-store-"));
  tempDirs.push(dir);
  return new EventStore({ databasePath: path.join(dir, "events.sqlite") });
}

describe("EventStore", () => {
  it("configures a busy timeout for transient concurrent SQLite access", () => {
    const store = createStore();

    expect(store.db.pragma("busy_timeout", { simple: true })).toBe(5000);
    store.close();
  });

  it("persists session lifecycle and events", () => {
    const store = createStore();
    const sessionId = createId("ses");

    store.appendEvent(
      createEvent({
        sessionId,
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
    );

    const normalizedCommand = normalizeCommand("pnpm test");
    store.appendEvent(
      createEvent({
        sessionId,
        type: "command.started",
        source: "terminal",
        payload: {
          commandText: "pnpm test",
          normalizedCommand,
          commandHash: hashString(normalizedCommand)
        }
      })
    );

    store.appendEvent(
      createEvent({
        sessionId,
        type: "session.ended",
        source: "cli",
        payload: {
          exitCode: 1,
          elapsedMs: 50,
          status: "failed"
        }
      })
    );

    expect(store.getSession(sessionId)?.status).toBe("failed");
    expect(store.listEvents(sessionId)).toHaveLength(3);
    store.close();
  });

  it("persists findings and reports", () => {
    const store = createStore();
    const sessionId = createId("ses");

    store.appendEvent(
      createEvent({
        sessionId,
        type: "detector.finding",
        source: "detector",
        payload: {
          findingId: "find_1",
          detectorId: "repeated-command",
          severity: "warning",
          confidence: 0.9,
          evidenceEventIds: ["evt_1"],
          title: "Repeated command",
          summary: "The same command repeated.",
          recoveryPrompt: "Stop and inspect."
        }
      })
    );
    store.appendEvent(
      createEvent({
        sessionId,
        type: "report.generated",
        source: "cli",
        payload: {
          path: "/tmp/report.md",
          summary: "1 finding"
        }
      })
    );

    expect(store.listFindings(sessionId)).toHaveLength(1);
    expect(store.listReports(sessionId)[0]?.path).toBe("/tmp/report.md");
    store.close();
  });
});
