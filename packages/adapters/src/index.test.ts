import { describe, expect, it } from "vitest";

import { adapterForDetection, commandName, resolveAdapter } from "./index.js";

describe("adapter command detection", () => {
  it.each([
    [["claude"], "claude-code", "Claude Code"],
    [["/usr/local/bin/codex"], "codex-cli", "Codex CLI"],
    [["opencode", "run", "fix tests"], "opencode", "OpenCode"],
    [["cursor-agent", "-p", "review"], "cursor-basic", "Cursor Agent"],
    [["agent", "chat", "fix bug"], "cursor-basic", "Cursor Agent"]
  ])("detects %s as %s", (command, adapterId, agentName) => {
    const detection = resolveAdapter(command);

    expect(detection.adapterId).toBe(adapterId);
    expect(detection.agentName).toBe(agentName);
    expect(detection.capability).toBe("identified");
    expect(detection.source).toBe("command");
  });

  it("falls back to the generic adapter for unknown command shapes", () => {
    const detection = resolveAdapter(["pnpm", "test"]);

    expect(detection.adapterId).toBe("generic");
    expect(detection.capability).toBe("generic");
    expect(detection.source).toBe("fallback");
  });

  it("uses explicit agent hints when they match a known adapter", () => {
    const detection = resolveAdapter(["pnpm", "test"], "codex");

    expect(detection.adapterId).toBe("codex-cli");
    expect(detection.source).toBe("hint");
    expect(detection.confidence).toBe(1);
  });

  it("keeps unknown hints as generic agent labels", () => {
    const detection = resolveAdapter(["custom-agent"], "local-helper");

    expect(detection.adapterId).toBe("generic");
    expect(detection.agentName).toBe("local-helper");
    expect(detection.source).toBe("fallback");
  });

  it("normalizes executable names from paths and Windows suffixes", () => {
    expect(commandName(["/opt/bin/claude.cmd"])).toBe("claude");
    expect(commandName(["C:\\Tools\\codex.exe"])).toBe("codex");
  });
});

describe("adapter registry", () => {
  it("returns an executable adapter for detections", () => {
    const detection = resolveAdapter(["claude"]);
    const adapter = adapterForDetection(detection);

    expect(adapter.id).toBe("claude-code");
    expect(adapter.start).toBeTypeOf("function");
  });
});
