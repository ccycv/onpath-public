import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { OnPathEvent } from "@onpath/core";

import { isIgnored, startFileWatcher } from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

describe("file watcher", () => {
  it("ignores generated directories", () => {
    const cwd = "/tmp/project";
    expect(isIgnored("/tmp/project/node_modules/pkg/index.js", cwd)).toBe(true);
    expect(isIgnored("/tmp/project/src/index.ts", cwd)).toBe(false);
  });

  it("emits file.changed events", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "onpath-watch-"));
    tempDirs.push(cwd);
    const events: OnPathEvent[] = [];
    const watcher = await startFileWatcher({
      sessionId: "ses_1",
      cwd,
      onEvent: (event) => {
        events.push(event);
      }
    });

    const filePath = path.join(cwd, "created.txt");
    writeFileSync(filePath, "hello");
    await new Promise((resolve) => setTimeout(resolve, 100));
    writeFileSync(filePath, "hello again");
    await waitFor(() => events.some((event) => event.type === "file.changed"));
    await watcher.close();

    expect(events[0]?.type).toBe("file.changed");
    if (events[0]?.type === "file.changed") {
      expect(events[0].payload.displayPath).toBe("created.txt");
    }
  });

  it("does not expose display paths when redacted", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "onpath-watch-redacted-"));
    tempDirs.push(cwd);
    mkdirSync(path.join(cwd, "src"));
    const events: OnPathEvent[] = [];
    const watcher = await startFileWatcher({
      sessionId: "ses_1",
      cwd,
      redactPaths: true,
      onEvent: (event) => {
        events.push(event);
      }
    });

    const filePath = path.join(cwd, "src", "created.txt");
    writeFileSync(filePath, "hello");
    await new Promise((resolve) => setTimeout(resolve, 100));
    writeFileSync(filePath, "hello again");
    await waitFor(() => events.some((event) => event.type === "file.changed"));
    await watcher.close();

    const event = events.find((item) => item.type === "file.changed");
    expect(event?.type).toBe("file.changed");
    if (event?.type === "file.changed") {
      expect(event.payload.displayPath).toBeUndefined();
    }
  }, 10_000);
});

async function waitFor(predicate: () => boolean): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > 10_000) {
      throw new Error("Timed out waiting for predicate.");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
