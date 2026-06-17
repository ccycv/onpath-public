import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createEvent, createId, hashString } from "@onpath/core";
import { EventStore } from "@onpath/event-store";
import { generateMarkdownReport } from "@onpath/reporter";

import {
  assertNoMcpMutationCapabilities,
  callMcpTool,
  createOnPathMcpServer,
  createMcpCapabilityManifest,
  discoverOnPathProjects,
  getMcpPrompt,
  listMcpPrompts,
  listMcpResources,
  listMcpTools,
  readMcpResource
} from "./index.js";
import { resolveMcpStdioCliOptions } from "./stdio.js";

describe("MCP server boundary", () => {
  it("exposes only read-only local tools and prohibited mutation capabilities", () => {
    const manifest = createMcpCapabilityManifest();
    const tools = listMcpTools();
    const prompts = listMcpPrompts();

    expect(manifest.localOnly).toBe(true);
    expect(manifest.transport).toBe("stdio");
    expect(manifest.readOnly).toBe(true);
    expect(manifest.remoteContacted).toBe(false);
    expect(manifest.tools).toContain("onpath_get_current_session");
    expect(manifest.tools).not.toContain("onpath_acknowledge_finding");
    expect(manifest.prohibitedCapabilities).toContain("acknowledge-finding");
    expect(() => assertNoMcpMutationCapabilities(manifest)).not.toThrow();
    expect(tools.every((tool) => tool.readOnly && !tool.mutatesState)).toBe(
      true
    );
    expect(prompts.map((prompt) => prompt.name)).toContain(
      "onpath_summarize_session"
    );
  });

  it("reads local sessions, findings, reports, and prompts without raw paths", async () => {
    const fixture = await createMcpFixture();
    const resources = listMcpResources({ databasePath: fixture.databasePath });

    expect(resources.map((resource) => resource.uri)).toContain(
      `onpath://sessions/${fixture.sessionId}/findings`
    );

    const currentSession = callMcpTool({
      databasePath: fixture.databasePath,
      toolName: "onpath_get_current_session"
    });
    expect(JSON.stringify(currentSession.content)).toContain(fixture.sessionId);
    expect(JSON.stringify(currentSession.content)).not.toContain(fixture.cwd);

    const findings = callMcpTool({
      databasePath: fixture.databasePath,
      toolName: "onpath_list_findings",
      arguments: { sessionId: fixture.sessionId }
    });
    expect(JSON.stringify(findings.content)).toContain(
      "repeated-failure-output"
    );
    expect(JSON.stringify(findings.content)).not.toContain(
      "src/auth/session.test.ts"
    );

    const report = callMcpTool({
      databasePath: fixture.databasePath,
      toolName: "onpath_get_report",
      arguments: { sessionId: fixture.sessionId, includeText: true }
    });
    expect(JSON.stringify(report.content)).toContain("# OnPath Session Report");

    const prompt = callMcpTool({
      databasePath: fixture.databasePath,
      toolName: "onpath_get_recovery_prompt",
      arguments: {
        sessionId: fixture.sessionId,
        findingId: fixture.finding.findingId
      }
    });
    expect(JSON.stringify(prompt.content)).toContain(
      "Stop editing. Explain why this command is still producing the same failure."
    );

    const resource = readMcpResource({
      databasePath: fixture.databasePath,
      uri: `onpath://sessions/${fixture.sessionId}/findings`
    });
    expect(resource.remoteContacted).toBe(false);
    expect(resource.contents[0]?.text).toContain("repeated-failure-output");
  });

  it("discovers project databases and resolves tools by project id", async () => {
    const fixture = await createMcpFixture();
    const projects = discoverOnPathProjects({
      workspaceRoots: [fixture.cwd]
    });

    expect(projects).toHaveLength(1);
    expect(projects[0]?.projectId).toBeTruthy();
    expect(projects[0]?.localPaths).toBeUndefined();

    const discovered = callMcpTool({
      boundary: { workspaceRoots: [fixture.cwd] },
      toolName: "onpath_discover_projects"
    });
    expect(JSON.stringify(discovered.content)).toContain(
      projects[0]!.projectId
    );
    expect(JSON.stringify(discovered.content)).not.toContain(fixture.cwd);

    const currentSession = callMcpTool({
      boundary: { workspaceRoots: [fixture.cwd] },
      toolName: "onpath_get_current_session",
      arguments: { projectId: projects[0]!.projectId }
    });
    expect(JSON.stringify(currentSession.content)).toContain(fixture.sessionId);

    const resource = readMcpResource({
      boundary: { workspaceRoots: [fixture.cwd] },
      uri: "onpath://projects"
    });
    expect(resource.contents[0]?.text).toContain(projects[0]!.projectId);
  });

  it("builds deterministic local MCP prompts", async () => {
    const fixture = await createMcpFixture();
    const recovery = getMcpPrompt({
      databasePath: fixture.databasePath,
      name: "onpath_recover_from_repeated_failure",
      arguments: {
        sessionId: fixture.sessionId,
        findingId: fixture.finding.findingId
      }
    });
    const summary = getMcpPrompt({
      databasePath: fixture.databasePath,
      name: "onpath_summarize_session",
      arguments: { sessionId: fixture.sessionId }
    });

    expect(recovery.remoteContacted).toBe(false);
    expect(recovery.messages[0]?.content.text).toContain(
      "Stop editing and analyze"
    );
    expect(summary.messages[0]?.content.text).toContain(
      "End with the smallest next verification step."
    );
  });

  it("serves tools and resources over an MCP transport", async () => {
    const fixture = await createMcpFixture();
    const server = createOnPathMcpServer({
      databasePath: fixture.databasePath
    });
    const client = new Client({
      name: "onpath-mcp-test",
      version: "0.0.0"
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toContain(
        "onpath_list_findings"
      );

      const result = await client.callTool({
        name: "onpath_list_findings",
        arguments: { sessionId: fixture.sessionId }
      });
      expect(JSON.stringify(result.content)).toContain(
        "repeated-failure-output"
      );

      const resource = await client.readResource({
        uri: `onpath://sessions/${fixture.sessionId}/findings`
      });
      const firstContent = resource.contents[0];
      if (!firstContent || !("text" in firstContent)) {
        throw new Error("Expected text resource content.");
      }
      expect(firstContent.text).toContain("repeated-failure-output");

      const prompt = await client.getPrompt({
        name: "onpath_summarize_session",
        arguments: { sessionId: fixture.sessionId }
      });
      expect(prompt.messages[0]?.content.type).toBe("text");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("resolves stdio CLI options", () => {
    expect(resolveMcpStdioCliOptions([], "/tmp/onpath")).toEqual({
      databasePath: undefined,
      workspaceRoots: ["/tmp/onpath"]
    });
    expect(
      resolveMcpStdioCliOptions(["--db", "events.sqlite"], "/tmp/onpath")
        .databasePath
    ).toBe("/tmp/onpath/events.sqlite");
    expect(
      resolveMcpStdioCliOptions(
        ["--workspace", "apps/api", "--workspace", "/srv/other"],
        "/tmp/onpath"
      ).workspaceRoots
    ).toEqual(["/tmp/onpath/apps/api", "/srv/other"]);
    expect(() => resolveMcpStdioCliOptions(["--db"])).toThrow("Missing value");
    expect(() => resolveMcpStdioCliOptions(["--workspace"])).toThrow(
      "Missing value"
    );
  });
});

async function createMcpFixture() {
  const cwd = mkdtempSync(path.join(tmpdir(), "onpath-mcp-"));
  mkdirSync(path.join(cwd, ".onpath"), { recursive: true });
  const databasePath = path.join(cwd, ".onpath", "events.sqlite");
  const reportPath = path.join(cwd, ".onpath", "reports", "session.md");
  const sessionId = createId("ses");
  const commandHash = hashString("pnpm test src/auth/session.test.ts");
  const outputSignature = hashString("Expected status 401, received 200");
  const startedAt = "2026-06-05T10:00:00.000Z";
  const endedAt = "2026-06-05T10:00:10.000Z";
  const store = new EventStore({ databasePath });

  const started = createEvent({
    sessionId,
    type: "session.started",
    source: "cli",
    occurredAt: startedAt,
    payload: {
      cwd,
      command: ["pnpm", "test", "src/auth/session.test.ts"],
      adapterName: "generic",
      startedBy: "run",
      configHash: hashString("config")
    }
  });
  const commandStarted = createEvent({
    sessionId,
    type: "command.started",
    source: "terminal",
    occurredAt: "2026-06-05T10:00:01.000Z",
    payload: {
      commandText: "pnpm test src/auth/session.test.ts",
      normalizedCommand: "pnpm test src/auth/session.test.ts",
      commandHash
    }
  });
  const commandEnded = createEvent({
    sessionId,
    type: "command.ended",
    source: "terminal",
    occurredAt: "2026-06-05T10:00:02.000Z",
    payload: {
      commandHash,
      exitCode: 1,
      durationMs: 1000,
      outputSignature,
      failureExcerpt:
        "FAIL src/auth/session.test.ts\nExpected status 401, received 200"
    }
  });
  const finding = {
    findingId: createId("find"),
    detectorId: "repeated-failure-output",
    severity: "warning" as const,
    confidence: 0.95,
    title: "Repeated failure output detected",
    summary:
      "Command produced the same failure 4 times: pnpm test src/auth/session.test.ts",
    evidenceEventIds: [commandEnded.id],
    recoveryPrompt: [
      "Stop editing. Explain why this command is still producing the same failure.",
      "Command: pnpm test src/auth/session.test.ts",
      "Failure: Expected status 401, received 200"
    ].join("\n"),
    attempts: 4,
    elapsedMs: 10000,
    commandHash,
    outputSignature,
    repeatedCommand: "pnpm test src/auth/session.test.ts",
    failureExcerpt: "Expected status 401, received 200"
  };
  const findingEvent = createEvent({
    sessionId,
    type: "detector.finding",
    source: "detector",
    occurredAt: "2026-06-05T10:00:03.000Z",
    payload: finding
  });
  const ended = createEvent({
    sessionId,
    type: "session.ended",
    source: "cli",
    occurredAt: endedAt,
    payload: {
      exitCode: 1,
      elapsedMs: 10000,
      status: "failed"
    }
  });

  const events = [started, commandStarted, commandEnded, findingEvent, ended];
  store.appendEvents(events);
  const report = await generateMarkdownReport({
    sessionId,
    cwd,
    command: ["pnpm", "test", "src/auth/session.test.ts"],
    events,
    findings: [finding],
    reportPath,
    startedAt,
    endedAt,
    exitCode: 1,
    redactPaths: false
  });
  store.appendEvent(report.event);
  store.close();
  writeFileSync(reportPath, report.markdown, "utf8");

  return {
    cwd,
    databasePath,
    sessionId,
    finding
  };
}
