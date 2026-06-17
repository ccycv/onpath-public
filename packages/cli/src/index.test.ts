import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execPath } from "node:process";

import { afterEach, describe, expect, it } from "vitest";

import { EventStore } from "@onpath/event-store";
import { createMockCloudTransport } from "@onpath/cloud-client";
import { createEvent } from "@onpath/core";

import {
  createProgram,
  parseDuration,
  resolveRunConfig,
  runConfigInitCommand,
  runConfigPrintCommand,
  runDataDeleteCommand,
  runDataExportCommand,
  runDataListCommand,
  runDaemonStartCommand,
  runDaemonStatusCommand,
  runDaemonStopCommand,
  runDoctorCommand,
  runLicenseLoginCommand,
  runLicenseStatusCommand,
  runOnPathSession,
  runRecoveryCommand,
  runReportCommand,
  runStatusCommand,
  runCloudStatusCommand,
  runIdeSnapshotCommand,
  runInstallCommand,
  runMcpInstallCommand,
  runMcpUninstallCommand,
  runDashboardConnectCommand,
  runDashboardPolicyPullCommand,
  runDashboardPolicyStatusCommand,
  runDashboardSessionHashCommand,
  runSyncUploadCommand,
  runUninstallCommand,
  runSupportBundleCommand,
  runSupportUploadCommand,
  runAnalyticsSummaryCommand,
  runSyncEnqueueCommand,
  runSyncPreviewCommand
} from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

function testIo(chunks: string[]) {
  return {
    stdout: {
      write: (chunk: string | Uint8Array) => {
        chunks.push(String(chunk));
        return true;
      }
    },
    stderr: { write: () => true }
  };
}

function interactiveStdin() {
  const listeners: Array<(chunk: Buffer | string) => void> = [];
  const stdin = {
    isTTY: true,
    setRawMode: () => undefined,
    resume: () => undefined,
    pause: () => undefined,
    once: (_event: "data", listener: (chunk: Buffer | string) => void) => {
      listeners.push(listener);
      return stdin;
    },
    send: (chunk: string) => {
      const listener = listeners.shift();
      listener?.(chunk);
    }
  };
  return stdin;
}

function writeStrictSupportBundle(filePath: string): void {
  writeFileSync(
    filePath,
    JSON.stringify(
      {
        schemaVersion: 1,
        remoteContacted: false,
        redaction: {
          mode: "strict-support",
          rawIncluded: false,
          rawSqliteIncluded: false,
          rawTerminalIncluded: false,
          rawCommandIncluded: false,
          rawPathsIncluded: false,
          sourceSnippetsIncluded: false
        },
        privacy: { ok: true },
        sessions: [{ id: "ses_support_1", findingCount: 1 }]
      },
      null,
      2
    ),
    "utf8"
  );
}

describe("CLI config", () => {
  it("parses durations", () => {
    expect(parseDuration("250ms")).toBe(250);
    expect(parseDuration("2s")).toBe(2000);
    expect(parseDuration("3m")).toBe(180000);
  });

  it("resolves run flags and command passthrough", () => {
    const config = resolveRunConfig(["pnpm", "test"], {
      threshold: 5,
      mode: "warn",
      cwd: ".",
      watchInterval: "250ms",
      fileWatch: false,
      redactPaths: true,
      interactive: false,
      quiet: true,
      json: true
    });

    expect(config.command).toEqual(["pnpm", "test"]);
    expect(config.threshold).toBe(5);
    expect(config.watchIntervalMs).toBe(250);
    expect(config.fileWatch).toBe(false);
    expect(config.redactPaths).toBe(true);
    expect(config.noInteractive).toBe(true);
    expect(config.quiet).toBe(true);
  });

  it("creates the run command", () => {
    const program = createProgram();
    expect(program.commands.map((command) => command.name())).toContain("run");
    expect(program.commands.map((command) => command.name())).toContain(
      "report"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "status"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "config"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "daemon"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "doctor"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "install"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "uninstall"
    );
    expect(program.commands.map((command) => command.name())).toContain("mcp");
    expect(program.commands.map((command) => command.name())).toContain(
      "license"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "cloud"
    );
    expect(program.commands.map((command) => command.name())).toContain("ide");
    expect(program.commands.map((command) => command.name())).toContain(
      "analytics"
    );
    expect(program.commands.map((command) => command.name())).toContain(
      "support"
    );
  });
});

describe("readiness commands", () => {
  it("creates and prints local project config", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-config-cli-"));
    tempDirs.push(cwd);
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: {
        write: (chunk: string | Uint8Array) => {
          stderrChunks.push(String(chunk));
          return true;
        }
      }
    };

    expect(runConfigInitCommand({ cwd, json: true }, io)).toBe(0);
    expect(existsSync(path.join(cwd, "onpath.config.json"))).toBe(true);
    expect(runConfigInitCommand({ cwd }, io)).toBe(2);
    expect(stderrChunks.join("")).toContain("Config already exists");

    expect(runConfigPrintCommand({ cwd, json: true }, io)).toBe(0);
    const output = stdoutChunks.join("");
    expect(output).toContain('"source":"file"');
    expect(output).toContain('"threshold":4');
    expect(output).toContain('"mode":"warn"');
  });

  it("prints install/uninstall plans and writes/removes Cursor MCP config", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-mcp-install-"));
    tempDirs.push(cwd);
    const codexChunks: string[] = [];
    const codexUninstallChunks: string[] = [];
    const claudeChunks: string[] = [];
    const claudeUninstallChunks: string[] = [];
    const cursorPlanChunks: string[] = [];
    const cursorChunks: string[] = [];
    const cursorUninstallChunks: string[] = [];
    const io = (chunks: string[]) => ({
      stdout: {
        write: (chunk: string | Uint8Array) => {
          chunks.push(String(chunk));
          return true;
        }
      },
      stderr: { write: () => true }
    });

    expect(
      runMcpInstallCommand(
        {
          tool: "codex",
          workspace: cwd,
          name: "onpath-test",
          print: true,
          json: true
        },
        io(codexChunks)
      )
    ).toBe(0);
    const codexPlan = JSON.parse(codexChunks.join("")) as {
      installed: boolean;
      args: string[];
      serverCommand: string[];
    };
    expect(codexPlan.installed).toBe(false);
    expect(codexPlan.args).toContain("add");
    expect(codexPlan.serverCommand).toContain("--workspace");
    expect(codexPlan.serverCommand).toContain(cwd);
    expect(codexPlan).toMatchObject({
      requiresToken: false,
      readOnly: true,
      remoteContacted: false
    });
    expect(
      runMcpUninstallCommand(
        {
          tool: "codex",
          workspace: cwd,
          name: "onpath-test",
          print: true,
          json: true
        },
        io(codexUninstallChunks)
      )
    ).toBe(0);
    const codexUninstallPlan = JSON.parse(codexUninstallChunks.join("")) as {
      removed: boolean;
      args: string[];
      mutatesToolConfig: boolean;
    };
    expect(codexUninstallPlan.removed).toBe(false);
    expect(codexUninstallPlan.args).toEqual(["mcp", "remove", "onpath-test"]);
    expect(codexUninstallPlan.mutatesToolConfig).toBe(true);

    expect(
      runInstallCommand(
        {
          tool: "claude",
          workspace: cwd,
          name: "onpath-test",
          print: true,
          json: true
        },
        io(claudeChunks)
      )
    ).toBe(0);
    const claudePlan = JSON.parse(claudeChunks.join("")) as {
      installed: boolean;
      args: string[];
      serverCommand: string[];
    };
    expect(claudePlan.installed).toBe(false);
    expect(claudePlan.args).toContain("add");
    expect(claudePlan.serverCommand).toContain("--workspace");
    expect(
      runUninstallCommand(
        {
          tool: "claude",
          workspace: cwd,
          name: "onpath-test",
          print: true,
          json: true
        },
        io(claudeUninstallChunks)
      )
    ).toBe(0);
    expect(claudeUninstallChunks.join("")).toContain('"removed":false');

    expect(
      runInstallCommand(
        {
          tool: "cursor",
          workspace: cwd,
          name: "onpath-test",
          scope: "project",
          print: true,
          json: true
        },
        io(cursorPlanChunks)
      )
    ).toBe(0);
    const cursorPlan = JSON.parse(cursorPlanChunks.join("")) as {
      installed: boolean;
      configPath: string;
      serverCommand: string[];
    };
    expect(cursorPlan.installed).toBe(false);
    expect(cursorPlan.configPath).toBe(path.join(cwd, ".cursor", "mcp.json"));
    expect(cursorPlan.serverCommand).toContain("--workspace");

    expect(
      runMcpInstallCommand(
        {
          tool: "cursor",
          workspace: cwd,
          name: "onpath-test",
          scope: "project",
          json: true
        },
        io(cursorChunks)
      )
    ).toBe(0);
    const cursorResult = JSON.parse(cursorChunks.join("")) as {
      installed: boolean;
    };
    const cursorConfig = JSON.parse(
      readFileSync(path.join(cwd, ".cursor", "mcp.json"), "utf8")
    ) as {
      mcpServers: Record<string, { args: string[] }>;
    };
    expect(cursorResult.installed).toBe(true);
    const cursorEntry = cursorConfig.mcpServers["onpath-test"];
    expect(cursorEntry).toBeDefined();
    expect(cursorEntry?.args).toContain("--workspace");

    expect(
      runMcpUninstallCommand(
        {
          tool: "cursor",
          workspace: cwd,
          name: "onpath-test",
          scope: "project",
          json: true
        },
        io(cursorUninstallChunks)
      )
    ).toBe(0);
    const cursorUninstallResult = JSON.parse(
      cursorUninstallChunks.join("")
    ) as { removed: boolean };
    const cursorConfigAfterUninstall = JSON.parse(
      readFileSync(path.join(cwd, ".cursor", "mcp.json"), "utf8")
    ) as {
      mcpServers: Record<string, { args: string[] }>;
    };
    expect(cursorUninstallResult.removed).toBe(true);
    expect(
      cursorConfigAfterUninstall.mcpServers["onpath-test"]
    ).toBeUndefined();
  });

  it("starts, reports, and stops the local daemon", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-daemon-cli-"));
    tempDirs.push(cwd);
    const stdoutChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: { write: () => true }
    };

    expect(await runDaemonStartCommand({ cwd, json: true }, io)).toBe(0);
    const statePath = path.join(cwd, ".onpath", "daemon-state.json");
    expect(existsSync(statePath)).toBe(true);
    expect(readFileSync(statePath, "utf8")).toContain("local-daemon");

    expect(runStatusCommand({ cwd, json: true }, io)).toBe(0);
    expect(stdoutChunks.join("")).toContain('"state":"running"');
    expect(runDaemonStatusCommand({ cwd, json: true }, io)).toBe(0);
    expect(stdoutChunks.join("")).toContain('"ownsSessions":true');

    expect(await runDaemonStopCommand({ cwd, json: true }, io)).toBe(0);
    expect(existsSync(statePath)).toBe(false);
  });

  it("fails clearly when daemon mode is required but unavailable", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-daemon-required-cli-"));
    tempDirs.push(cwd);
    const stderrChunks: string[] = [];

    const exitCode = await runOnPathSession(
      {
        command: [execPath, "-e", "process.exit(0);"],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: true,
        json: false,
        daemon: "require"
      },
      {
        stdout: { write: () => true },
        stderr: {
          write: (chunk: string | Uint8Array) => {
            stderrChunks.push(String(chunk));
            return true;
          }
        }
      }
    );

    expect(exitCode).toBe(2);
    expect(stderrChunks.join("")).toContain("OnPath daemon unavailable");
  });

  it("reports local status from an existing event database", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-status-cli-"));
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [execPath, "-e", "process.exit(0);"],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const stdoutChunks: string[] = [];
    expect(
      runStatusCommand(
        { cwd, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const status = JSON.parse(stdoutChunks.join("")) as {
      remoteContacted: boolean;
      sessions: { total: number; completed: number };
      latestSession?: { status: string };
    };
    expect(status.remoteContacted).toBe(false);
    expect(status.sessions.total).toBe(1);
    expect(status.sessions.completed).toBe(1);
    expect(status.latestSession?.status).toBe("completed");
  });

  it("reports active running sessions and intervention state without raw local data", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-active-status-cli-"));
    tempDirs.push(cwd);
    const db = path.join(cwd, ".onpath", "events.sqlite");
    const sessionId = "ses_active_status";
    const store = new EventStore({ databasePath: db });
    try {
      store.appendEvent(
        createEvent({
          sessionId,
          type: "session.started",
          source: "cli",
          payload: {
            cwd,
            command: ["codex", "exec", "fix the auth test"],
            agentName: "Codex CLI",
            adapterName: "codex-cli",
            startedBy: "run",
            configHash: "cfg_active"
          }
        })
      );
      store.appendEvent(
        createEvent({
          sessionId,
          type: "intervention.requested",
          source: "policy",
          payload: {
            mode: "pause",
            findingId: "find_active_1",
            message: "Policy team/repeated-failure-output selected pause"
          }
        })
      );
    } finally {
      store.close();
    }

    const stdoutChunks: string[] = [];
    expect(
      runStatusCommand(
        { cwd, active: true, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const status = JSON.parse(stdoutChunks.join("")) as {
      active: {
        remoteContacted: boolean;
        sessions: Array<{
          id: string;
          cwdHash: string;
          commandHash: string;
          adapterName: string;
          latestIntervention?: {
            findingId: string;
            state: string;
            mode: string;
            messageHash: string;
          };
        }>;
      };
    };
    const activeOutput = JSON.stringify(status.active);
    expect(status.active.remoteContacted).toBe(false);
    expect(status.active.sessions).toHaveLength(1);
    expect(status.active.sessions[0]?.id).toBe(sessionId);
    expect(status.active.sessions[0]?.adapterName).toBe("codex-cli");
    expect(status.active.sessions[0]?.latestIntervention).toMatchObject({
      findingId: "find_active_1",
      state: "requested",
      mode: "pause"
    });
    expect(status.active.sessions[0]?.latestIntervention?.messageHash).toMatch(
      /^[a-f0-9]{64}$/u
    );
    expect(activeOutput).not.toContain(cwd);
    expect(activeOutput).not.toContain("fix the auth test");
    expect(activeOutput).not.toContain("selected pause");
  });

  it("prints and writes local session reports from the event database", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-report-cli-"));
    const reportPath = path.join(cwd, "manual-report.md");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [execPath, "-e", "process.exit(0);"],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const stdoutChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: { write: () => true }
    };

    expect(await runReportCommand({ cwd }, io)).toBe(0);
    expect(stdoutChunks.join("")).toContain("# OnPath Session Report");
    expect(stdoutChunks.join("")).toContain("No detector findings.");

    expect(
      await runReportCommand({ cwd, output: reportPath, json: true }, io)
    ).toBe(0);
    expect(readFileSync(reportPath, "utf8")).toContain(
      "# OnPath Session Report"
    );
    expect(stdoutChunks.join("")).toContain('"written":true');
  });

  it("shows, copies, and writes local recovery prompts from stored findings", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-recovery-cli-"));
    const recoveryPath = path.join(cwd, "recovery.txt");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        daemon: "off",
        fileWatch: false,
        redactPaths: true,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId: string;
    let findingId: string;
    try {
      sessionId = store.listSessions(1)[0]!.id;
      findingId = store.listFindings(sessionId).at(-1)!.id;
    } finally {
      store.close();
    }

    const showChunks: string[] = [];
    expect(
      runRecoveryCommand(
        { db, action: "show", session: sessionId, finding: findingId },
        testIo(showChunks)
      )
    ).toBe(0);
    const shown = showChunks.join("");
    expect(shown).toContain("OnPath recovery prompt");
    expect(shown).toContain("Raw prompt scope: local only");
    expect(shown).toContain("Remote contacted: no");
    expect(shown).toContain("pnpm test");

    let copied = "";
    const copyChunks: string[] = [];
    expect(
      runRecoveryCommand(
        {
          db,
          action: "copy",
          latest: true,
          clipboardWriter: (text) => {
            copied = text;
            return { ok: true, tool: "test-clipboard" };
          }
        },
        testIo(copyChunks)
      )
    ).toBe(0);
    expect(copied).toContain("Use this OnPath recovery prompt");
    expect(copied).toContain("pnpm test");
    expect(copyChunks.join("")).toContain("Clipboard tool: test-clipboard");

    const writeChunks: string[] = [];
    expect(
      runRecoveryCommand(
        { db, action: "write", latest: true, output: recoveryPath, json: true },
        testIo(writeChunks)
      )
    ).toBe(0);
    expect(readFileSync(recoveryPath, "utf8")).toContain("pnpm test");
    const written = JSON.parse(writeChunks.join("")) as {
      localOnly: boolean;
      rawIncluded: boolean;
      remoteContacted: boolean;
      prompt: string;
    };
    expect(written.localOnly).toBe(true);
    expect(written.rawIncluded).toBe(true);
    expect(written.remoteContacted).toBe(false);
    expect(written.prompt).toContain("Use this OnPath recovery prompt");
  });

  it("warns on repeated live terminal output before the child exits", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-output-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";

    let warningAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
              "    console.log('Expected status 401, received 200');",
              "    console.log('ONPATH_COMMAND_END exit=1');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(1), 350);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "warn",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (
                !warningAt &&
                String(chunk).includes("Finding type: repeated-failure-output")
              ) {
                warningAt = Date.now();
              }
              return true;
            }
          }
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(1);
      expect(warningAt).toBeGreaterThan(0);
      expect(warningAt - startedAt).toBeLessThan(300);
      expect(endedAt - warningAt).toBeGreaterThan(150);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const findings = store.listFindings(sessionId);
      expect(
        findings.filter(
          (finding) => finding.detectorId === "repeated-failure-output"
        )
      ).toHaveLength(1);
    } finally {
      store.close();
    }
  });

  it("blocks repeated live terminal output before the child exits", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-block-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";

    let warningAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
              "    console.log('Expected status 401, received 200');",
              "    console.log('ONPATH_COMMAND_END exit=1');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(0), 1000);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "block",
          policyCliAction: "block",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (!warningAt && String(chunk).includes("selected block")) {
                warningAt = Date.now();
              }
              return true;
            }
          }
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(4);
      expect(warningAt).toBeGreaterThan(0);
      expect(warningAt - startedAt).toBeLessThan(300);
      expect(endedAt - startedAt).toBeLessThan(700);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const events = store.listEvents(sessionId);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.requested" &&
            event.payload.mode === "block"
        )
      ).toBe(true);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.resolved" &&
            event.payload.resolution === "blocked"
        )
      ).toBe(true);
      expect(
        events.some(
          (event) =>
            event.type === "session.ended" && event.payload.exitCode === 4
        )
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("keeps critical block notices visible in quiet mode", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-quiet-block-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
              "    console.log('NOISY_CHILD_OUTPUT_SHOULD_BE_SUPPRESSED');",
              "    console.log('Expected status 401, received 200');",
              "    console.log('ONPATH_COMMAND_END exit=1');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(0), 1000);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "block",
          policyCliAction: "block",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          quiet: true,
          json: false
        },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              stderrChunks.push(String(chunk));
              return true;
            }
          }
        }
      );

      expect(exitCode).toBe(4);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const stdout = stdoutChunks.join("");
    const stderr = stderrChunks.join("");
    expect(stdout).not.toContain("NOISY_CHILD_OUTPUT_SHOULD_BE_SUPPRESSED");
    expect(stderr).not.toContain("NOISY_CHILD_OUTPUT_SHOULD_BE_SUPPRESSED");
    expect(stderr).toContain("Policy decision:");
    expect(stderr).toContain("selected block");
    expect(stderr).toContain("onpath recovery show --session");
  });

  it("pauses repeated live terminal output and continues after TTY input", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-pause-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";
    const stdin = interactiveStdin();

    let pausedAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('Expected status 401, received 200');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(0), 250);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "pause",
          policyCliAction: "pause",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (!pausedAt && String(chunk).includes("OnPath paused")) {
                pausedAt = Date.now();
                setTimeout(() => stdin.send("c"), 120);
              }
              return true;
            }
          },
          stdin
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(0);
      expect(pausedAt).toBeGreaterThan(0);
      expect(pausedAt - startedAt).toBeLessThan(300);
      expect(endedAt - pausedAt).toBeGreaterThanOrEqual(120);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const events = store.listEvents(sessionId);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.requested" &&
            event.payload.mode === "pause"
        )
      ).toBe(true);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.resolved" &&
            event.payload.resolution === "continued"
        )
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("does not wait for TTY input when noInteractive is enabled", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-no-interactive-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";
    const stdin = interactiveStdin();

    let prompted = false;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('Expected status 401, received 200');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(0), 120);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "pause",
          policyCliAction: "pause",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          noInteractive: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (String(chunk).includes("OnPath paused")) prompted = true;
              return true;
            }
          },
          stdin
        }
      );

      expect(exitCode).toBe(0);
      expect(prompted).toBe(false);
      expect(Date.now() - startedAt).toBeLessThan(700);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const events = store.listEvents(sessionId);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.resolved" &&
            event.payload.resolution === "continued"
        )
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("shows report command and copies recovery prompt from a paused run", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-pause-actions-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";
    const stdin = interactiveStdin();
    const stderrChunks: string[] = [];
    let copiedPrompt = "";
    let sentReportAction = false;
    let sentCopyAction = false;
    let sentContinueAction = false;

    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('Expected status 401, received 200');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(0), 250);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "pause",
          policyCliAction: "pause",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              const text = String(chunk);
              stderrChunks.push(text);
              const stderr = stderrChunks.join("");
              if (!sentReportAction && stderr.includes("OnPath paused")) {
                sentReportAction = true;
                setTimeout(() => stdin.send("o"), 20);
              } else if (
                !sentCopyAction &&
                stderr.includes("Report command: onpath report")
              ) {
                sentCopyAction = true;
                setTimeout(() => stdin.send("p"), 20);
              } else if (
                !sentContinueAction &&
                stderr.includes("Copied recovery prompt locally")
              ) {
                sentContinueAction = true;
                setTimeout(() => stdin.send("c"), 20);
              }
              return true;
            }
          },
          clipboardWriter: (text) => {
            copiedPrompt = text;
            return { ok: true, tool: "test-clipboard" };
          },
          stdin
        }
      );

      const stderr = stderrChunks.join("");
      expect(exitCode).toBe(0);
      expect(stderr).toContain("[p]copy recovery prompt");
      expect(stderr).toContain("[o]show report command");
      expect(stderr).toContain("Report command: onpath report");
      expect(stderr).toContain(
        "The local report is generated when this run ends."
      );
      expect(stderr).toContain(
        "Copied recovery prompt locally with test-clipboard"
      );
      expect(copiedPrompt).toContain(
        "Stop editing. Explain why this command is still producing the same failure."
      );
      expect(copiedPrompt).toContain("Failure: Expected status 401");
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }
  });

  it("stops a paused run when the TTY action requests stop", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-pause-stop-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";
    const stdin = interactiveStdin();

    let pausedAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "let i = 0;",
              "function tick() {",
              "  if (i < 4) {",
              "    console.log('Expected status 401, received 200');",
              "    i += 1;",
              "    setTimeout(tick, 25);",
              "    return;",
              "  }",
              "  setTimeout(() => process.exit(0), 1000);",
              "}",
              "tick();"
            ].join("")
          ],
          threshold: 4,
          mode: "pause",
          policyCliAction: "pause",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (!pausedAt && String(chunk).includes("OnPath paused")) {
                pausedAt = Date.now();
                setTimeout(() => stdin.send("s"), 40);
              }
              return true;
            }
          },
          stdin
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(5);
      expect(pausedAt).toBeGreaterThan(0);
      expect(endedAt - startedAt).toBeLessThan(700);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const events = store.listEvents(sessionId);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.resolved" &&
            event.payload.resolution === "stopped"
        )
      ).toBe(true);
      expect(
        events.some(
          (event) =>
            event.type === "session.ended" && event.payload.exitCode === 5
        )
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("warns when the time budget is crossed while the child is still running", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-budget-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";

    let warningAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [execPath, "-e", "setTimeout(() => process.exit(0), 350);"],
          threshold: 4,
          timeBudgetMs: 80,
          mode: "warn",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (
                !warningAt &&
                String(chunk).includes("Finding type: time-budget-exceeded")
              ) {
                warningAt = Date.now();
              }
              return true;
            }
          }
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(0);
      expect(warningAt).toBeGreaterThan(0);
      expect(warningAt - startedAt).toBeLessThan(220);
      expect(endedAt - warningAt).toBeGreaterThan(100);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      expect(
        store
          .listFindings(sessionId)
          .some((finding) => finding.detectorId === "time-budget-exceeded")
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("uses watch interval detector passes while the child is still running", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-watch-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";

    let warningAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [execPath, "-e", "setTimeout(() => process.exit(0), 320);"],
          threshold: 4,
          timeBudgetMs: 80,
          watchIntervalMs: 25,
          mode: "warn",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (
                !warningAt &&
                String(chunk).includes("Finding type: time-budget-exceeded")
              ) {
                warningAt = Date.now();
              }
              return true;
            }
          }
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(0);
      expect(warningAt).toBeGreaterThan(0);
      expect(warningAt - startedAt).toBeLessThan(180);
      expect(endedAt - warningAt).toBeGreaterThan(100);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      expect(
        store
          .listFindings(sessionId)
          .some((finding) => finding.detectorId === "time-budget-exceeded")
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("warns on repeated live file edits before the child exits", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-live-file-cli-"));
    tempDirs.push(cwd);
    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";

    let warningAt = 0;
    const startedAt = Date.now();
    try {
      const exitCode = await runOnPathSession(
        {
          command: [
            execPath,
            "-e",
            [
              "const fs = require('fs');",
              "const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
              "(async () => {",
              "  fs.mkdirSync('src', { recursive: true });",
              "  for (let i = 0; i < 5; i++) {",
              "    fs.writeFileSync('src/retry-target.ts', `attempt ${i}\\n`, 'utf8');",
              "    await wait(150);",
              "  }",
              "  await wait(500);",
              "  process.exit(1);",
              "})();"
            ].join("")
          ],
          threshold: 4,
          mode: "warn",
          cwd,
          daemon: "off",
          fileWatch: true,
          redactPaths: true,
          json: false
        },
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              if (
                !warningAt &&
                String(chunk).includes("Finding type: repeated-file-edit")
              ) {
                warningAt = Date.now();
              }
              return true;
            }
          }
        }
      );
      const endedAt = Date.now();

      expect(exitCode).toBe(1);
      expect(warningAt).toBeGreaterThan(0);
      expect(warningAt - startedAt).toBeLessThan(900);
      expect(endedAt - warningAt).toBeGreaterThan(150);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const findings = store.listFindings(sessionId);
      expect(
        findings.filter(
          (finding) => finding.detectorId === "repeated-file-edit"
        )
      ).toHaveLength(1);
      expect(
        store
          .listEvents(sessionId)
          .filter((event) => event.type === "file.changed")
      ).toHaveLength(5);
    } finally {
      store.close();
    }
  });

  it("lists, exports, and deletes local session data with analytics exclusion", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-data-cli-"));
    const queueDir = path.join(cwd, "sync-queue");
    const reportPath = path.join(cwd, ".onpath", "reports", "manual.md");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          "console.log('token=super-secret-value'); process.exit(0);"
        ],
        threshold: 4,
        mode: "warn",
        reportPath,
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId: string;
    try {
      sessionId = store.listSessions(1)[0]!.id;
    } finally {
      store.close();
    }

    const listChunks: string[] = [];
    const exportChunks: string[] = [];
    const deleteChunks: string[] = [];
    const analyticsChunks: string[] = [];
    const io = (chunks: string[]) => ({
      stdout: {
        write: (chunk: string | Uint8Array) => {
          chunks.push(String(chunk));
          return true;
        }
      },
      stderr: { write: () => true }
    });

    expect(runDataListCommand({ db, json: true }, io(listChunks))).toBe(0);
    expect(listChunks.join("")).toContain(sessionId);
    expect(listChunks.join("")).not.toContain(cwd);

    expect(
      runDataExportCommand(
        { db, session: sessionId, json: true },
        io(exportChunks)
      )
    ).toBe(0);
    const exported = exportChunks.join("");
    expect(exported).toContain('"rawIncluded": false');
    expect(exported).not.toContain(cwd);
    expect(exported).not.toContain("token=super-secret-value");

    expect(
      runSyncEnqueueCommand(
        { db, session: sessionId, queue: queueDir, json: true },
        io([])
      )
    ).toBe(0);

    expect(
      runDataDeleteCommand(
        { db, session: sessionId, json: true },
        io(deleteChunks)
      )
    ).toBe(0);
    expect(deleteChunks.join("")).toContain('"deleted":true');
    expect(existsSync(reportPath)).toBe(false);

    const markerPath = path.join(cwd, ".onpath", "deleted-sessions.json");
    expect(readFileSync(markerPath, "utf8")).toContain(sessionId);
    expect(runDataListCommand({ db, json: true }, io([]))).toBe(0);

    expect(
      runAnalyticsSummaryCommand(
        {
          queue: queueDir,
          deletedSessions: markerPath,
          privacyThreshold: 1,
          json: true
        },
        io(analyticsChunks)
      )
    ).toBe(0);
    const analytics = JSON.parse(analyticsChunks.join("")) as {
      retainedPayloadCount: number;
      deletedSessionCount: number;
    };
    expect(analytics.retainedPayloadCount).toBe(0);
    expect(analytics.deletedSessionCount).toBe(1);
  });

  it("runs local doctor checks without remote contact", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-doctor-cli-"));
    tempDirs.push(cwd);
    const stdoutChunks: string[] = [];

    expect(
      runDoctorCommand(
        { cwd, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const result = JSON.parse(stdoutChunks.join("")) as {
      ok: boolean;
      remoteContacted: boolean;
      runtimeMode: string;
      currentOnPathBinary?: string;
      mcpServer: { entrypoint: string; exists: boolean; command: string[] };
      toolBinaries: {
        codex: { found: boolean; message: string };
        claude: { found: boolean; message: string };
        cursorAgent: { found: boolean; message: string };
      };
      database: { exists: boolean; path: string; sessionCount: number };
      checks: Array<{ name: string; status: string }>;
    };
    expect(result.ok).toBe(true);
    expect(result.remoteContacted).toBe(false);
    expect(result.runtimeMode).toBe("source-build");
    expect(result.currentOnPathBinary).toBeDefined();
    expect(result.mcpServer.entrypoint).toContain("mcp-server");
    expect(result.mcpServer.command).toContain("--workspace");
    expect(result.toolBinaries.codex.message).toContain("codex");
    expect(result.toolBinaries.claude.message).toContain("claude");
    expect(result.toolBinaries.cursorAgent.message).toContain("cursor-agent");
    expect(result.database.exists).toBe(false);
    expect(result.database.sessionCount).toBe(0);
    expect(result.checks.map((check) => check.name)).toContain("sqlite");
  });

  it("writes a strict-redacted support bundle without raw local data", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-support-cli-"));
    const output = path.join(cwd, "support", "bundle.json");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "console.log('ONPATH_COMMAND_START pnpm test src/private.test.ts');",
            "console.log('token=super-secret-value');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const stdoutChunks: string[] = [];
    expect(
      runSupportBundleCommand(
        { cwd, output, redacted: true, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const result = JSON.parse(stdoutChunks.join("")) as {
      written: boolean;
      privacy: { ok: boolean };
      bundlePath?: string;
      bundlePathHash: string;
      sessionCount: number;
    };
    const bundle = readFileSync(output, "utf8");
    expect(result.written).toBe(true);
    expect(result.privacy.ok).toBe(true);
    expect(result.bundlePath).toBeUndefined();
    expect(result.bundlePathHash).toBeDefined();
    expect(result.sessionCount).toBe(1);
    expect(bundle).toContain('"mode": "strict-support"');
    expect(bundle).toContain('"rawSqliteIncluded": false');
    expect(bundle).toContain('"rawTerminalIncluded": false');
    expect(bundle).toContain('"rawCommandIncluded": false');
    expect(bundle).toContain('"redactedReportPreview"');
    expect(bundle).not.toContain(cwd);
    expect(bundle).not.toContain("events.sqlite");
    expect(bundle).not.toContain("pnpm test src/private.test.ts");
    expect(bundle).not.toContain("token=super-secret-value");
    expect(bundle).not.toContain("Expected status 401, received 200");
    expect(bundle).not.toContain("src/private.test.ts");
  });

  it("dry-runs explicit support upload without contacting the network", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-support-upload-dry-"));
    tempDirs.push(dir);
    const bundlePath = path.join(dir, "support.json");
    const token = "ags_dashboard_token_1234567890abcdef";
    const reason = "Support case for dashboard sync failure";
    writeStrictSupportBundle(bundlePath);

    const stdoutChunks: string[] = [];
    expect(
      await runSupportUploadCommand(
        {
          bundle: bundlePath,
          session: "ses_support_1",
          reason,
          org: "org_test",
          workspace: "workspace_test",
          origin: "https://api.onpath.test",
          token,
          dryRun: true,
          json: true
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
      )
    ).toBe(0);

    const output = JSON.parse(stdoutChunks.join("")) as {
      dryRun: boolean;
      remoteContacted: boolean;
      payloadClass: string;
      explicitSupportConsent: boolean;
      payload: { reasonHash: string; payloadClass: string };
      dashboardSupportBundle: {
        product: string;
        runtime: { remoteContacted: boolean };
        redaction: { rawIncluded: boolean };
        status?: { latestSessionId?: string };
        consent?: {
          explicitSupportConsent: boolean;
          reasonHash?: string;
          supportBundleId?: string;
        };
      };
    };
    const outputText = stdoutChunks.join("");
    expect(output.dryRun).toBe(true);
    expect(output.remoteContacted).toBe(false);
    expect(output.payloadClass).toBe("support-bundle");
    expect(output.explicitSupportConsent).toBe(true);
    expect(output.payload.payloadClass).toBe("support-bundle");
    expect(output.payload.reasonHash).toBeTruthy();
    expect(output.dashboardSupportBundle.product).toBe("onpath");
    expect(output.dashboardSupportBundle.runtime.remoteContacted).toBe(false);
    expect(output.dashboardSupportBundle.redaction.rawIncluded).toBe(false);
    expect(output.dashboardSupportBundle.status?.latestSessionId).toBe(
      "ses_support_1"
    );
    expect(output.dashboardSupportBundle.consent).toMatchObject({
      explicitSupportConsent: true,
      reasonHash: output.payload.reasonHash
    });
    expect(output.dashboardSupportBundle.consent?.supportBundleId).toBeTruthy();
    expect(outputText).not.toContain(reason);
    expect(outputText).not.toContain(token);
    expect(outputText).not.toContain(bundlePath);
  });

  it("uploads explicit support metadata to dashboard support intake", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-support-upload-"));
    tempDirs.push(dir);
    const bundlePath = path.join(dir, "support.json");
    const token = "ags_dashboard_token_1234567890abcdef";
    const reason = "Support case for API staging";
    writeStrictSupportBundle(bundlePath);

    const transport = createMockCloudTransport({
      "POST /api/dashboard/support-bundles": {
        status: 202,
        body: {
          ok: true,
          endpoint: "POST /api/dashboard/support-bundles",
          schemaVersion: 1,
          data: {
            accepted: true,
            workspaceId: "workspace_test"
          }
        }
      }
    });
    const stdoutChunks: string[] = [];
    expect(
      await runSupportUploadCommand(
        {
          bundle: bundlePath,
          session: "ses_support_1",
          reason,
          org: "org_test",
          workspace: "workspace_test",
          origin: "https://api.onpath.test",
          token,
          transport,
          json: true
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
      )
    ).toBe(0);

    const requests = transport.requests();
    const requestText = JSON.stringify(requests[0]);
    const outputText = stdoutChunks.join("");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.path).toBe("/api/dashboard/support-bundles");
    expect(requestText).toContain('"supportBundle"');
    expect(requestText).toContain('"product":"onpath"');
    expect(requestText).toContain('"rawIncluded":false');
    expect(requestText).not.toContain(reason);
    expect(requestText).not.toContain(bundlePath);
    expect(outputText).toContain('"remoteContacted":true');
    expect(outputText).toContain('"workspaceId":"workspace_test"');
    expect(outputText).not.toContain(token);
    expect(outputText).not.toContain(reason);
  });

  it("rejects unsafe support upload bundles before contacting the network", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-support-upload-bad-"));
    tempDirs.push(dir);
    const bundlePath = path.join(dir, "support.json");
    writeFileSync(
      bundlePath,
      JSON.stringify({
        schemaVersion: 1,
        remoteContacted: false,
        redaction: {
          rawIncluded: false,
          rawSqliteIncluded: false,
          rawTerminalIncluded: false,
          rawCommandIncluded: false,
          rawPathsIncluded: false,
          sourceSnippetsIncluded: false
        },
        unsafe: "token=super-secret-value"
      }),
      "utf8"
    );
    const transport = createMockCloudTransport({
      "POST /v1/support/bundle": {
        status: 202,
        body: {
          schemaVersion: 1,
          uploadId: "upl_support_bad",
          accepted: true,
          receivedPayloads: 1
        }
      }
    });

    expect(
      await runSupportUploadCommand(
        {
          bundle: bundlePath,
          session: "ses_support_1",
          reason: "Support case",
          org: "org_test",
          workspace: "workspace_test",
          origin: "https://api.onpath.test",
          token: "ags_dashboard_token_1234567890abcdef",
          transport,
          json: true
        },
        {
          stdout: { write: () => true },
          stderr: { write: () => true }
        }
      )
    ).toBe(3);
    expect(transport.requests()).toHaveLength(0);
  });
});

describe("license commands", () => {
  it("stores and reports token status without printing the token", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-license-cli-"));
    tempDirs.push(dir);
    const tokenPath = path.join(dir, "license.json");
    const token = "ags_cli_token_1234567890abcdef";
    const stdoutChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: {
        write: () => true
      }
    };

    expect(
      runLicenseLoginCommand({ token, store: tokenPath, json: true }, io)
    ).toBe(0);
    expect(runLicenseStatusCommand({ store: tokenPath, json: true }, io)).toBe(
      0
    );

    const output = stdoutChunks.join("");
    expect(output).toContain('"state":"present"');
    expect(output).not.toContain(token);
  });

  it("does not fail source-build status when no token is present", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-license-cli-"));
    tempDirs.push(dir);
    const stdoutChunks: string[] = [];

    expect(
      runLicenseStatusCommand(
        { store: path.join(dir, "missing.json") },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: {
            write: () => true
          }
        }
      )
    ).toBe(0);
    expect(stdoutChunks.join("")).toContain("License status: missing");
  });
});

describe("cloud commands", () => {
  it("reports offline cloud status without printing raw tokens", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "onpath-cloud-cli-"));
    tempDirs.push(dir);
    const tokenPath = path.join(dir, "license.json");
    const token = "ags_cli_cloud_1234567890abcdef";
    const stdoutChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: {
        write: () => true
      }
    };

    expect(
      runLicenseLoginCommand({ token, store: tokenPath, json: true }, io)
    ).toBe(0);
    expect(await runCloudStatusCommand({ store: tokenPath }, io)).toBe(0);

    const output = stdoutChunks.join("");
    expect(output).toContain("Cloud API: disabled/offline");
    expect(output).toContain("Remote contacted: no");
    expect(output).not.toContain(token);
  });
});

describe("ide commands", () => {
  it("renders a read-only local IDE snapshot without execution capabilities", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-ide-cli-"));
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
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
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId = "";
    try {
      sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
    } finally {
      store.close();
    }

    const stdoutChunks: string[] = [];
    expect(
      runIdeSnapshotCommand(
        { db, session: sessionId, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const output = stdoutChunks.join("");
    expect(output).toContain('"readOnly": true');
    expect(output).toContain('"remoteContacted": false');
    expect(output).toContain('"pty-write"');
    expect(output).toContain('"shell-execution"');
    expect(output).toContain('"repeated-failure-output"');
    expect(output).not.toContain("src/auth/session.test.ts");
  });
});

describe("analytics commands", () => {
  it("summarizes local sync queue payloads without remote contact", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-analytics-cli-"));
    const queueDir = path.join(cwd, "queue");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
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
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId = "";
    try {
      sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
    } finally {
      store.close();
    }

    expect(
      runSyncEnqueueCommand(
        {
          db,
          session: sessionId,
          queue: queueDir,
          json: true
        },
        {
          stdout: { write: () => true },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const stdoutChunks: string[] = [];
    expect(
      runAnalyticsSummaryCommand(
        { queue: queueDir, privacyThreshold: 1, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const output = stdoutChunks.join("");
    expect(output).toContain('"sessionsMonitored"');
    expect(output).toContain('"stuckLoopRate"');
    expect(output).not.toContain("Expected status 401");
    expect(output).not.toContain("src/auth/session.test.ts");
  });
});

describe("runOnPathSession", () => {
  it("runs a monitored session and writes warning/report output", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-cli-"));
    tempDirs.push(cwd);
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const exitCode = await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: {
          write: (chunk: string | Uint8Array) => {
            stdoutChunks.push(String(chunk));
            return true;
          }
        },
        stderr: {
          write: (chunk: string | Uint8Array) => {
            stderrChunks.push(String(chunk));
            return true;
          }
        }
      }
    );

    expect(exitCode).toBe(1);
    expect(stdoutChunks.join("")).toContain("ONPATH_COMMAND_START");
    expect(stderrChunks.join("")).toContain(
      "OnPath: possible stuck loop detected"
    );
    expect(stderrChunks.join("")).toContain("Repeated failure hash:");
    expect(stderrChunks.join("")).toContain("Suggested recovery prompt hash:");
    expect(stderrChunks.join("")).toContain(
      "Recovery prompt is stored locally."
    );
    expect(stderrChunks.join("")).toContain("onpath recovery show --session");
    expect(stderrChunks.join("")).toContain("onpath recovery copy --session");
    expect(stderrChunks.join("")).not.toContain(
      "Expected status 401, received 200"
    );
    expect(stderrChunks.join("")).not.toContain("src/auth/session.test.ts");

    const store = new EventStore({
      databasePath: path.join(cwd, ".onpath", "events.sqlite")
    });
    try {
      const sessionId = store.db
        .prepare("select id from sessions limit 1")
        .get() as { id: string };
      const events = store.listEvents(sessionId.id);
      expect(events.some((event) => event.type.startsWith("sync."))).toBe(
        false
      );
    } finally {
      store.close();
    }
  });

  it("applies a local project policy and records audit decisions", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-policy-cli-"));
    const reportPath = path.join(cwd, "policy-report.md");
    const policyPath = path.join(cwd, "onpath.policy.json");
    tempDirs.push(cwd);

    writeFileSync(
      policyPath,
      JSON.stringify(
        {
          schemaVersion: 1,
          rules: [
            {
              id: "project-bypass-repeated-failure",
              description: "Allow one more trace collection run.",
              when: {
                detectorId: "repeated-failure-output",
                minAttempts: 4
              },
              action: "bypass",
              requireReason: true
            }
          ]
        },
        null,
        2
      ),
      "utf8"
    );

    const stderrChunks: string[] = [];
    const exitCode = await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        reportPath,
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false,
        policyPath,
        bypassReason: "Collecting one final trace before changing code."
      },
      {
        stdout: {
          write: () => true
        },
        stderr: {
          write: (chunk: string | Uint8Array) => {
            stderrChunks.push(String(chunk));
            return true;
          }
        }
      }
    );

    const store = new EventStore({
      databasePath: path.join(cwd, ".onpath", "events.sqlite")
    });
    try {
      const sessionId = store.db
        .prepare("select id from sessions limit 1")
        .get() as { id: string };
      const events = store.listEvents(sessionId.id);
      const policyDecision = events.find(
        (event) =>
          event.type === "policy.decision" &&
          event.payload.ruleId === "project-bypass-repeated-failure"
      );
      const report = readFileSync(reportPath, "utf8");

      expect(exitCode).toBe(1);
      expect(stderrChunks.join("")).not.toContain(
        "Finding type: repeated-failure-output"
      );
      expect(policyDecision?.type).toBe("policy.decision");
      if (policyDecision?.type !== "policy.decision") {
        throw new Error("Expected policy.decision event");
      }
      expect(policyDecision?.payload.action).toBe("bypass");
      expect(policyDecision?.payload.reason).toContain("final trace");
      expect(report).toContain("## Policy Decisions");
      expect(report).toContain(
        "bypass via project/project-bypass-repeated-failure"
      );
    } finally {
      store.close();
    }
  });

  it("emits a time-budget finding when a session exceeds the configured budget", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-budget-cli-"));
    const reportPath = path.join(cwd, "budget-report.md");
    tempDirs.push(cwd);
    const stderrChunks: string[] = [];

    const exitCode = await runOnPathSession(
      {
        command: [execPath, "-e", "setTimeout(() => process.exit(0), 50)"],
        threshold: 4,
        timeBudgetMs: 1,
        mode: "warn",
        reportPath,
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: {
          write: (chunk: string | Uint8Array) => {
            stderrChunks.push(String(chunk));
            return true;
          }
        }
      }
    );

    const report = readFileSync(reportPath, "utf8");
    expect(exitCode).toBe(0);
    expect(stderrChunks.join("")).toContain(
      "Finding type: time-budget-exceeded"
    );
    expect(report).toContain("Time budget exceeded");
  });

  it("emits repeated-edit and no-progress findings from file changes", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-no-progress-cli-"));
    const reportPath = path.join(cwd, "no-progress-report.md");
    tempDirs.push(cwd);
    const stderrChunks: string[] = [];

    const exitCode = await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "const fs = require('fs');",
            "const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
            "(async () => {",
            "fs.mkdirSync('src', { recursive: true });",
            "for (let i = 0; i < 8; i++) {",
            "fs.writeFileSync('src/auth.ts', `attempt ${i}\\n`, 'utf8');",
            "await wait(150);",
            "}",
            "await wait(250);",
            "process.exit(1);",
            "})();"
          ].join("")
        ],
        threshold: 4,
        timeBudgetMs: 1,
        mode: "warn",
        reportPath,
        cwd,
        fileWatch: true,
        redactPaths: true,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: {
          write: (chunk: string | Uint8Array) => {
            stderrChunks.push(String(chunk));
            return true;
          }
        }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    try {
      const sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
      const findings = store.listFindings(sessionId);
      const detectorIds = findings.map((finding) => finding.detectorId);
      const report = readFileSync(reportPath, "utf8");

      expect(exitCode).toBe(1);
      expect(detectorIds).toContain("repeated-file-edit");
      expect(detectorIds).toContain("no-progress-session");
      expect(stderrChunks.join("")).toContain(
        "Finding type: repeated-file-edit"
      );
      expect(stderrChunks.join("")).toContain(
        "Finding type: no-progress-session"
      );
      expect(report).toContain("Repeated file edit detected");
      expect(report).toContain("No-progress session detected");
    } finally {
      store.close();
    }
  });

  it("persists identified adapter labels for known command shapes", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-adapter-"));
    const binDir = path.join(cwd, "bin");
    const commandPath = path.join(binDir, "codex");
    tempDirs.push(cwd);

    mkdirSync(binDir, { recursive: true });
    writeFileSync(
      commandPath,
      [
        "#!/usr/bin/env node",
        "console.log('Codex adapter metadata smoke');",
        "process.exit(0);",
        ""
      ].join("\n"),
      "utf8"
    );
    chmodSync(commandPath, 0o755);

    const exitCode = await runOnPathSession(
      {
        command: [commandPath],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: {
          write: () => true
        },
        stderr: {
          write: () => true
        }
      }
    );

    const store = new EventStore({
      databasePath: path.join(cwd, ".onpath", "events.sqlite")
    });
    try {
      const sessionId = store.db
        .prepare("select id from sessions limit 1")
        .get() as { id: string };
      const session = store.getSession(sessionId.id);
      const events = store.listEvents(sessionId.id);
      const started = events.find((event) => event.type === "session.started");

      expect(exitCode).toBe(0);
      expect(session?.adapterName).toBe("codex-cli");
      expect(started?.type).toBe("session.started");
      expect(started?.payload.agentName).toBe("Codex CLI");
      expect(started?.payload.adapterName).toBe("codex-cli");
    } finally {
      store.close();
    }
  });

  it("previews and queues sync payloads only through explicit sync commands", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-sync-cli-"));
    const queueDir = path.join(cwd, "queue");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId = "";
    try {
      sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
    } finally {
      store.close();
    }

    const previewChunks: string[] = [];
    const queueChunks: string[] = [];
    const io = (chunks: string[]) => ({
      stdout: {
        write: (chunk: string | Uint8Array) => {
          chunks.push(String(chunk));
          return true;
        }
      },
      stderr: {
        write: () => true
      }
    });

    expect(
      runSyncPreviewCommand(
        { db, session: sessionId, json: true },
        io(previewChunks)
      )
    ).toBe(0);
    expect(previewChunks.join("")).toContain(
      '"payloadClass": "finding-summary"'
    );
    expect(previewChunks.join("")).not.toContain("Expected status 401");
    expect(previewChunks.join("")).not.toContain("src/auth/session.test.ts");

    expect(
      runSyncEnqueueCommand(
        { db, session: sessionId, queue: queueDir, json: true },
        io(queueChunks)
      )
    ).toBe(0);
    expect(queueChunks.join("")).toContain('"remoteContacted":false');

    const syncStore = new EventStore({ databasePath: db });
    try {
      const events = syncStore.listEvents(sessionId);
      expect(events.some((event) => event.type === "sync.queued")).toBe(true);
      expect(
        readFileSync(path.join(queueDir, "sync-queue.json"), "utf8")
      ).toContain("finding-summary");
    } finally {
      syncStore.close();
    }
  });

  it("connects a dashboard workspace without printing raw tokens", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-dashboard-cli-"));
    tempDirs.push(cwd);
    const token = "ags_dashboard_token_1234567890abcdef";
    const tokenStore = path.join(cwd, "license.json");
    const connection = path.join(cwd, "dashboard.json");
    const stdoutChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: {
        write: () => true
      }
    };

    expect(
      runDashboardConnectCommand(
        {
          org: "org_test",
          workspace: "workspace_test",
          origin: "https://api.onpath.test",
          token,
          store: tokenStore,
          connection,
          json: true
        },
        io
      )
    ).toBe(0);

    const output = stdoutChunks.join("");
    const connectionText = readFileSync(connection, "utf8");
    expect(output).toContain('"ok":true');
    expect(output).toContain('"remoteContacted":false');
    expect(output).not.toContain(token);
    expect(connectionText).toContain('"orgId": "org_test"');
    expect(connectionText).not.toContain(token);
    expect(readFileSync(tokenStore, "utf8")).toContain(token);
  });

  it("prints dashboard session manifest hashes without raw tokens", () => {
    const token = "ags_dashboard_manifest_token_1234567890abcdef";
    const stdoutChunks: string[] = [];
    const io = {
      stdout: {
        write: (chunk: string | Uint8Array) => {
          stdoutChunks.push(String(chunk));
          return true;
        }
      },
      stderr: {
        write: () => true
      }
    };

    expect(
      runDashboardSessionHashCommand(
        {
          token,
          subject: "usr_viewer",
          org: "org_test",
          workspace: "workspace_test",
          role: "viewer",
          json: true
        },
        io
      )
    ).toBe(0);

    const output = stdoutChunks.join("");
    const parsed = JSON.parse(output) as {
      entry: {
        subjectId: string;
        tokenHash: string;
        memberships: Array<{ role: string }>;
      };
      remoteContacted: boolean;
      rawTokenIncluded: boolean;
    };
    expect(output).not.toContain(token);
    expect(parsed.entry.subjectId).toBe("usr_viewer");
    expect(parsed.entry.tokenHash).toMatch(/^[a-f0-9]{16}$/u);
    expect(parsed.entry.memberships[0]?.role).toBe("viewer");
    expect(parsed.remoteContacted).toBe(false);
    expect(parsed.rawTokenIncluded).toBe(false);
  });

  it("rejects unsupported dashboard session manifest roles", () => {
    const stderrChunks: string[] = [];
    const io = {
      stdout: { write: () => true },
      stderr: {
        write: (chunk: string | Uint8Array) => {
          stderrChunks.push(String(chunk));
          return true;
        }
      }
    };

    expect(
      runDashboardSessionHashCommand(
        {
          token: "ags_dashboard_manifest_token_1234567890abcdef",
          subject: "usr_viewer",
          org: "org_test",
          workspace: "workspace_test",
          role: "editor"
        },
        io
      )
    ).toBe(2);
    expect(stderrChunks.join("")).toContain("Unsupported --role");
  });

  it("pulls hosted dashboard policy into the default local team policy", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-policy-pull-cli-"));
    tempDirs.push(cwd);
    const connectionPath = path.join(cwd, "dashboard.json");
    const tokenPath = path.join(cwd, "token.json");
    const token = "ags_dashboard_token_1234567890abcdef";
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let requestedUrl = "";
    let requestedAuth = "";

    expect(
      runDashboardConnectCommand(
        {
          org: "org_test",
          workspace: "workspace_test",
          origin: "https://api.onpath.test",
          token,
          store: tokenPath,
          connection: connectionPath,
          json: true
        },
        {
          stdout: { write: () => true },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);

    const fetchPolicy = ((
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1]
    ) => {
      requestedUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      requestedAuth = String(
        (init?.headers as Record<string, string> | undefined)?.Authorization ??
          ""
      );
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            schemaVersion: 1,
            data: {
              rules: [
                {
                  id: "repeated-failure-output",
                  detectorId: "repeated-failure-output",
                  description: "Pause repeated failures.",
                  action: "pause",
                  minAttempts: 3,
                  enabled: true,
                  requireReason: false
                },
                {
                  id: "repeated-command",
                  detectorId: "repeated-command",
                  action: "block",
                  minAttempts: 5,
                  enabled: false
                }
              ]
            }
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" }
          }
        )
      );
    }) as typeof fetch;

    expect(
      await runDashboardPolicyPullCommand(
        {
          cwd,
          connection: connectionPath,
          store: tokenPath,
          fetch: fetchPolicy,
          json: true
        },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              stderrChunks.push(String(chunk));
              return true;
            }
          }
        }
      )
    ).toBe(0);

    const policyPath = path.join(cwd, ".onpath", "team-policy.json");
    const policy = JSON.parse(readFileSync(policyPath, "utf8")) as {
      rules: Array<{
        id: string;
        action: string;
        when: { detectorId: string; minAttempts: number };
      }>;
    };
    const result = JSON.parse(stdoutChunks.join("")) as {
      policyPath: string;
      enrollmentPath: string;
      policyHash: string;
      ruleCount: number;
      remoteContacted: boolean;
      tokenHash: string;
    };

    expect(stderrChunks.join("")).toBe("");
    expect(requestedUrl).toBe(
      "https://api.onpath.test/api/account/policy?orgId=org_test&workspaceId=workspace_test"
    );
    expect(requestedAuth).toBe(`Bearer ${token}`);
    expect(stdoutChunks.join("")).not.toContain(token);
    expect(result.policyPath).toBe(policyPath);
    expect(result.enrollmentPath).toBe(
      path.join(cwd, ".onpath", "team-policy.enrollment.json")
    );
    expect(result.policyHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(result.ruleCount).toBe(1);
    expect(result.remoteContacted).toBe(true);
    expect(result.tokenHash).toMatch(/^[a-f0-9]{16}$/u);
    expect(policy.rules).toHaveLength(1);
    expect(policy.rules[0]?.id).toBe("repeated-failure-output");
    expect(policy.rules[0]?.action).toBe("pause");
    expect(policy.rules[0]?.when.minAttempts).toBe(3);
    expect(
      resolveRunConfig([execPath, "-e", "process.exit(0)"], { cwd })
        .teamPolicyPath
    ).toBe(policyPath);

    const statusChunks: string[] = [];
    expect(
      runDashboardPolicyStatusCommand(
        { cwd, json: true },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              statusChunks.push(String(chunk));
              return true;
            }
          },
          stderr: { write: () => true }
        }
      )
    ).toBe(0);
    const status = JSON.parse(statusChunks.join("")) as {
      active: boolean;
      source: string;
      ruleCount: number;
      policyHash: string;
      orgId: string;
      workspaceId: string;
      remoteContacted: boolean;
    };
    expect(status.active).toBe(true);
    expect(status.source).toBe("hosted-dashboard");
    expect(status.ruleCount).toBe(1);
    expect(status.policyHash).toBe(result.policyHash);
    expect(status.orgId).toBe("org_test");
    expect(status.workspaceId).toBe("workspace_test");
    expect(status.remoteContacted).toBe(false);
  });

  it("enforces a pulled hosted dashboard policy during local runs", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-policy-block-cli-"));
    tempDirs.push(cwd);
    const connectionPath = path.join(cwd, "dashboard.json");
    const tokenPath = path.join(cwd, "token.json");

    expect(
      runDashboardConnectCommand(
        {
          org: "org_test",
          workspace: "workspace_test",
          origin: "https://api.onpath.test",
          token: "ags_dashboard_token_1234567890abcdef",
          store: tokenPath,
          connection: connectionPath,
          json: true
        },
        { stdout: { write: () => true }, stderr: { write: () => true } }
      )
    ).toBe(0);

    const fetchPolicy = (() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            schemaVersion: 1,
            data: {
              rules: [
                {
                  id: "repeated-failure-output",
                  detectorId: "repeated-failure-output",
                  description: "Block repeated failures.",
                  action: "block",
                  minAttempts: 4,
                  enabled: true,
                  requireReason: false
                }
              ]
            }
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" }
          }
        )
      )) as typeof fetch;

    expect(
      await runDashboardPolicyPullCommand(
        {
          cwd,
          connection: connectionPath,
          store: tokenPath,
          fetch: fetchPolicy,
          json: true
        },
        { stdout: { write: () => true }, stderr: { write: () => true } }
      )
    ).toBe(0);

    const previousDisablePty = process.env.ONPATH_DISABLE_PTY;
    process.env.ONPATH_DISABLE_PTY = "1";
    const stderrChunks: string[] = [];
    try {
      const command = [
        execPath,
        "-e",
        [
          "let i = 0;",
          "function tick() {",
          "  if (i < 8) {",
          "    console.log('Expected status 401, received 200');",
          "    i += 1;",
          "    setTimeout(tick, 20);",
          "    return;",
          "  }",
          "  setTimeout(() => process.exit(0), 500);",
          "}",
          "tick();"
        ].join("")
      ];
      const exitCode = await runOnPathSession(
        resolveRunConfig(command, {
          threshold: 4,
          mode: "warn",
          cwd,
          daemon: "off",
          fileWatch: false,
          redactPaths: true,
          json: false
        }),
        {
          stdout: { write: () => true },
          stderr: {
            write: (chunk: string | Uint8Array) => {
              stderrChunks.push(String(chunk));
              return true;
            }
          }
        }
      );

      expect(exitCode).toBe(4);
    } finally {
      if (previousDisablePty === undefined) {
        delete process.env.ONPATH_DISABLE_PTY;
      } else {
        process.env.ONPATH_DISABLE_PTY = previousDisablePty;
      }
    }

    expect(stderrChunks.join("")).toContain("Policy decision:");
    expect(stderrChunks.join("")).toContain("team/repeated-failure-output");

    const store = new EventStore({
      databasePath: path.join(cwd, ".onpath", "events.sqlite")
    });
    try {
      const sessionId = store.listSessions(1)[0]!.id;
      const events = store.listEvents(sessionId);
      expect(
        events.some(
          (event) =>
            event.type === "policy.decision" &&
            event.payload.action === "block" &&
            event.payload.policySource === "team"
        )
      ).toBe(true);
      expect(
        events.some(
          (event) =>
            event.type === "intervention.resolved" &&
            event.payload.resolution === "blocked"
        )
      ).toBe(true);
    } finally {
      store.close();
    }
  });

  it("dry-runs dashboard sync upload without contacting the network", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-upload-dry-cli-"));
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId = "";
    try {
      sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
    } finally {
      store.close();
    }

    const stdoutChunks: string[] = [];
    expect(
      await runSyncUploadCommand(
        {
          db,
          session: sessionId,
          org: "org_test",
          workspace: "workspace_test",
          token: "ags_dashboard_token_1234567890abcdef",
          origin: "https://api.onpath.test",
          dryRun: true,
          json: true
        },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: {
            write: () => true
          }
        }
      )
    ).toBe(0);

    const output = stdoutChunks.join("");
    expect(output).toContain('"dryRun":true');
    expect(output).toContain('"previewMatchesUpload":true');
    expect(output).toContain('"remoteContacted":false');
    expect(output).toContain('"payloadClass":"finding-summary"');
    expect(output).not.toContain("Expected status 401");
    expect(output).not.toContain("src/auth/session.test.ts");
  });

  it("uploads through an explicit dashboard command and records local audit events", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-upload-cli-"));
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId = "";
    try {
      sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
    } finally {
      store.close();
    }

    const transport = createMockCloudTransport({
      "POST /api/dashboard/ingest": {
        status: 202,
        body: {
          ok: true,
          endpoint: "POST /api/dashboard/ingest",
          schemaVersion: 1,
          data: {
            workspaceId: "workspace_test",
            acceptedPayloads: 1,
            duplicatePayloads: 0,
            retainedPayloads: 1,
            prunedPayloads: 0
          }
        }
      }
    });
    const stdoutChunks: string[] = [];
    expect(
      await runSyncUploadCommand(
        {
          db,
          session: sessionId,
          org: "org_test",
          workspace: "workspace_test",
          token: "ags_dashboard_token_1234567890abcdef",
          origin: "https://api.onpath.test",
          transport,
          json: true
        },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: {
            write: () => true
          }
        }
      )
    ).toBe(0);

    expect(transport.requests()).toHaveLength(1);
    expect(transport.requests()[0]?.path).toBe("/api/dashboard/ingest");
    expect(JSON.stringify(transport.requests()[0]?.body)).not.toContain(
      "Expected status 401"
    );
    expect(stdoutChunks.join("")).toContain('"remoteContacted":true');

    const auditStore = new EventStore({ databasePath: db });
    try {
      const syncCompleted = auditStore
        .listEvents(sessionId)
        .filter((event) => event.type === "sync.completed");
      expect(syncCompleted.length).toBeGreaterThan(0);
      expect(syncCompleted[0]?.payload).toMatchObject({
        status: "sent",
        remoteContacted: true
      });
    } finally {
      auditStore.close();
    }
  });

  it("retains failed queued dashboard uploads with retry metadata", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "onpath-upload-queue-cli-"));
    const queueDir = path.join(cwd, "queue");
    tempDirs.push(cwd);

    await runOnPathSession(
      {
        command: [
          execPath,
          "-e",
          [
            "for (let i = 0; i < 4; i++) {",
            "console.log('ONPATH_COMMAND_START pnpm test src/auth/session.test.ts');",
            "console.log('Expected status 401, received 200');",
            "console.log('ONPATH_COMMAND_END exit=1');",
            "}",
            "process.exit(1);"
          ].join("")
        ],
        threshold: 4,
        mode: "warn",
        cwd,
        fileWatch: false,
        redactPaths: false,
        json: false
      },
      {
        stdout: { write: () => true },
        stderr: { write: () => true }
      }
    );

    const db = path.join(cwd, ".onpath", "events.sqlite");
    const store = new EventStore({ databasePath: db });
    let sessionId = "";
    try {
      sessionId = (
        store.db.prepare("select id from sessions limit 1").get() as {
          id: string;
        }
      ).id;
    } finally {
      store.close();
    }

    expect(
      runSyncEnqueueCommand(
        {
          db,
          session: sessionId,
          queue: queueDir,
          json: true
        },
        {
          stdout: {
            write: () => true
          },
          stderr: {
            write: () => true
          }
        }
      )
    ).toBe(0);

    const transport = createMockCloudTransport({
      "POST /api/dashboard/ingest": {
        status: 503
      }
    });
    const stdoutChunks: string[] = [];
    expect(
      await runSyncUploadCommand(
        {
          queue: queueDir,
          org: "org_test",
          workspace: "workspace_test",
          token: "ags_dashboard_token_1234567890abcdef",
          origin: "https://api.onpath.test",
          transport,
          maxBatchSize: 1,
          json: true
        },
        {
          stdout: {
            write: (chunk: string | Uint8Array) => {
              stdoutChunks.push(String(chunk));
              return true;
            }
          },
          stderr: {
            write: () => true
          }
        }
      )
    ).toBe(1);

    const queue = JSON.parse(
      readFileSync(path.join(queueDir, "sync-queue.json"), "utf8")
    ) as {
      entries: Array<{
        attempts: number;
        queuedAt: string;
        nextAttemptAt: string;
      }>;
    };
    const uploadResult = JSON.parse(stdoutChunks.join("")) as {
      failed: number;
      retained: number;
    };
    expect(uploadResult.failed).toBe(1);
    expect(uploadResult.retained).toBe(queue.entries.length);
    expect(queue.entries[0]?.attempts).toBe(1);
    expect(queue.entries[0]?.nextAttemptAt).not.toBe(
      queue.entries[0]?.queuedAt
    );
  });

  it("runs the Phase 3 stuck-loop fixture and writes a reviewable report", async () => {
    const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
    const cwd = path.join(repoRoot, "examples", "stuck-loop-fixture");
    const dataDir = path.join(cwd, ".onpath");
    const tempDir = mkdtempSync(path.join(tmpdir(), "onpath-phase3-"));
    const reportPath = path.join(tempDir, "session-report.md");
    tempDirs.push(tempDir, dataDir);

    rmSync(dataDir, { force: true, recursive: true });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const exitCode = await runOnPathSession(
      {
        command: [execPath, "scripts/stuck-agent.mjs"],
        threshold: 4,
        mode: "warn",
        reportPath,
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
        stderr: {
          write: (chunk: string | Uint8Array) => {
            stderrChunks.push(String(chunk));
            return true;
          }
        }
      }
    );

    const stderr = stderrChunks.join("");
    const report = readFileSync(reportPath, "utf8");

    expect(exitCode).toBe(1);
    expect(stdoutChunks.join("")).toContain("ONPATH_COMMAND_START");
    expect(stderr).toContain("Finding type: repeated-command");
    expect(stderr).toContain("Finding type: repeated-failure-output");
    expect(stderr).toContain("Suggested recovery prompt hash:");
    expect(stderr).toContain("Recovery prompt is stored locally.");
    expect(stderr).toContain("onpath recovery show --session");
    expect(report).toContain("Repeated command detected");
    expect(report).toContain("Repeated failure output detected");
    expect(report).toContain("Failure excerpt hash:");
    expect(report).toContain("Recovery prompt hash:");
    expect(report).not.toContain("Expected status 401, received 200");
    expect(report).not.toContain("scripts/stuck-agent.mjs");
    expect(existsSync(path.join(dataDir, "events.sqlite"))).toBe(true);
  });
});
