import { execPath } from "node:process";

import { describe, expect, it } from "vitest";

import type { OnPathEvent } from "@onpath/core";

import { runTerminalCommand } from "./index.js";

describe("runTerminalCommand", () => {
  it("honors ONPATH_DISABLE_PTY for deterministic direct fallback", async () => {
    const events: OnPathEvent[] = [];
    const result = await runTerminalCommand({
      sessionId: "ses_1",
      command: [execPath, "-e", "console.log('direct fallback')"],
      cwd: process.cwd(),
      env: {
        ONPATH_DISABLE_PTY: "1"
      },
      onEvent: (event) => {
        events.push(event);
      }
    });

    expect(result.usedPty).toBe(false);
    expect(result.exitCode).toBe(0);
    expect(events.some((event) => event.type === "command.ended")).toBe(true);
  });

  it("runs a direct command and emits terminal events", async () => {
    const events: OnPathEvent[] = [];
    const result = await runTerminalCommand({
      sessionId: "ses_1",
      command: [execPath, "-e", "console.log('hello')"],
      cwd: process.cwd(),
      usePty: false,
      onEvent: (event) => {
        events.push(event);
      }
    });

    expect(result.exitCode).toBe(0);
    expect(events.some((event) => event.type === "terminal.output")).toBe(true);
    expect(events.some((event) => event.type === "command.started")).toBe(true);
    expect(events.some((event) => event.type === "command.ended")).toBe(true);
  });

  it("terminates a direct command when the abort signal fires", async () => {
    const events: OnPathEvent[] = [];
    const controller = new AbortController();
    const startedAt = Date.now();
    const result = await runTerminalCommand({
      sessionId: "ses_1",
      command: [execPath, "-e", "setTimeout(() => process.exit(0), 1000);"],
      cwd: process.cwd(),
      usePty: false,
      signal: controller.signal,
      onEvent: (event) => {
        events.push(event);
        if (event.type === "command.started") {
          setTimeout(() => controller.abort(), 40).unref?.();
        }
      }
    });

    expect(Date.now() - startedAt).toBeLessThan(500);
    expect(result.exitCode).toBeNull();
    expect(events.some((event) => event.type === "command.ended")).toBe(true);
  });

  it("exposes direct process pause and resume controls", async () => {
    const events: OnPathEvent[] = [];
    const startedAt = Date.now();
    const result = await runTerminalCommand({
      sessionId: "ses_1",
      command: [execPath, "-e", "setTimeout(() => process.exit(0), 260);"],
      cwd: process.cwd(),
      usePty: false,
      onControl: (control) => {
        setTimeout(() => control.pause(), 40).unref?.();
        setTimeout(() => control.resume(), 180).unref?.();
      },
      onEvent: (event) => {
        events.push(event);
      }
    });

    expect(result.exitCode).toBe(0);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(250);
    expect(events.some((event) => event.type === "command.ended")).toBe(true);
  });

  it("detects command markers from scripted stand-ins", async () => {
    const events: OnPathEvent[] = [];
    await runTerminalCommand({
      sessionId: "ses_1",
      command: [
        execPath,
        "-e",
        [
          "for (let i = 0; i < 4; i++) {",
          "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
          "console.log('Expected status 401, received 200');",
          "console.log('ONPATH_COMMAND_END exit=1');",
          "}"
        ].join("")
      ],
      cwd: process.cwd(),
      usePty: false,
      onEvent: (event) => {
        events.push(event);
      }
    });

    const ended = events.filter((event) => event.type === "command.ended");
    expect(ended.length).toBeGreaterThanOrEqual(4);
  });
});
