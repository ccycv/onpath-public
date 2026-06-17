import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execPath } from "node:process";

import { afterEach, expect, it } from "vitest";

import { EventStore } from "@onpath/event-store";

import {
  getDaemonStatus,
  runLocalSession,
  runSessionViaDaemon,
  serveDaemon,
  stopDaemon
} from "./index.js";

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await stopDaemon(dir).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

it("runs a local session without remote contact", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "onpath-daemon-local-"));
  tempDirs.push(cwd);

  const exitCode = await runLocalSession(
    {
      command: [execPath, "-e", "console.log('daemon local session');"],
      threshold: 4,
      mode: "warn",
      cwd,
      fileWatch: false,
      redactPaths: true,
      json: false
    },
    {
      stdout: { write: () => true },
      stderr: { write: () => true }
    },
    { source: "daemon", startedBy: "daemon" }
  );

  expect(exitCode).toBe(0);
  const db = path.join(cwd, ".onpath", "events.sqlite");
  const reportDir = path.join(cwd, ".onpath", "reports");
  expect(existsSync(db)).toBe(true);
  expect(existsSync(reportDir)).toBe(true);

  const store = new EventStore({ databasePath: db });
  try {
    const session = store.listSessions(1)[0]!;
    const events = store.listEvents(session.id);
    expect(
      events.find((event) => event.type === "session.started")?.source
    ).toBe("daemon");
    expect(
      events.find((event) => event.type === "session.started")?.payload
    ).toMatchObject({ startedBy: "daemon" });
    expect(
      events.find((event) => event.type === "report.generated")?.source
    ).toBe("daemon");
  } finally {
    store.close();
  }
});

it("serves daemon sessions over the project socket", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "onpath-daemon-socket-"));
  tempDirs.push(cwd);
  let readyResolve: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    readyResolve = resolve;
  });
  const server = serveDaemon({
    cwd,
    onReady: () => {
      readyResolve?.();
    }
  });
  await ready;

  expect(getDaemonStatus(cwd)).toMatchObject({
    state: "running",
    healthy: true,
    ownsSessions: true,
    remoteContacted: false
  });

  const stdoutChunks: string[] = [];
  const exitCode = await runSessionViaDaemon(
    {
      command: [execPath, "-e", "console.log('daemon socket session');"],
      threshold: 4,
      mode: "warn",
      cwd,
      fileWatch: false,
      redactPaths: true,
      json: false
    },
    {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: { write: () => true }
    }
  );

  expect(exitCode).toBe(0);
  expect(stdoutChunks.join("")).toContain("daemon socket session");
  await stopDaemon(cwd);
  await server;
  expect(getDaemonStatus(cwd).state).toBe("not-running");
});
