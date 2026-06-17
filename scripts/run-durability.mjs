#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(
  readFileSync(path.join(root, "package.json"), "utf8")
);
const target = `${os.platform()}-${os.arch()}`;
const artifactDir = path.join(root, "artifacts", "durability");
const workspaceRoot = path.join(artifactDir, `workspace-${target}`);
const summaryPath = path.join(artifactDir, `summary-${target}.json`);
const transcriptPath = path.join(artifactDir, `transcript-${target}.txt`);
const cliPath = path.join(root, "packages", "cli", "dist", "index.js");
const transcript = [];

rmSync(workspaceRoot, { recursive: true, force: true });
mkdirSync(workspaceRoot, { recursive: true });
mkdirSync(artifactDir, { recursive: true });

runRequired("build", "pnpm", ["build"], { stdio: "inherit" });

const { EventStore } = await import(
  pathToFileURL(path.join(root, "packages", "event-store", "dist", "index.js"))
    .href
);
const { runTerminalCommand } = await import(
  pathToFileURL(
    path.join(root, "packages", "terminal-wrapper", "dist", "index.js")
  ).href
);

const scenarios = [];
scenarios.push(await runLongRunningScenario());
scenarios.push(await runLargeOutputScenario());
scenarios.push(await runRepeatedEditScenario());
scenarios.push(await runInterruptedScenario());
scenarios.push(await runNonZeroScenario());
scenarios.push(await runConcurrentScenario());
scenarios.push(await runSqliteBusyScenario(scenarios.at(-1).workspace));
scenarios.push(await runDirectProcessFallbackScenario());

const summary = {
  schemaVersion: 1,
  version: packageJson.version,
  target,
  generatedAt: new Date().toISOString(),
  status: "passed",
  reportOutputBoundary: {
    defaultReportIncludesRawTerminalOutput: false,
    outputSignatureExcerptMaxChars: 500,
    checkedBy: "large-output"
  },
  sqlite: {
    busyTimeoutMs: 5000,
    checkedBy: "sqlite-busy"
  },
  scenarios: scenarios.map((scenario) => ({
    name: scenario.name,
    status: scenario.status,
    workspace: path.relative(root, scenario.workspace),
    sessionCount: scenario.sessionCount,
    findings: scenario.findings,
    notes: scenario.notes
  }))
};

writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
writeFileSync(transcriptPath, `${transcript.join("\n\n")}\n`, "utf8");
console.log(JSON.stringify(summary, null, 2));

async function runLongRunningScenario() {
  const workspace = scenarioWorkspace("long-running");
  const agent = writeAgent(
    workspace,
    "long-running-agent.mjs",
    [
      "const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
      "console.log('ONPATH_COMMAND_START node long-running');",
      "await wait(950);",
      "console.log('still working after budget');",
      "console.log('ONPATH_COMMAND_END exit=0');",
      "process.exit(0);",
      ""
    ].join("\n")
  );
  runCli(
    [
      "run",
      "--time-budget",
      "250ms",
      "--cwd",
      workspace,
      "--no-file-watch",
      "--",
      process.execPath,
      agent
    ],
    { expectedStatus: 0, label: "long-running" }
  );
  const inspected = inspectWorkspace(workspace);
  assertCondition(
    inspected.sessions[0]?.status === "completed",
    "long-running session did not complete",
    inspected
  );
  assertIncludes(inspected.findingIds, "time-budget-exceeded");
  return scenarioSummary("long-running", workspace, inspected, [
    "Completed after crossing the configured time budget."
  ]);
}

async function runLargeOutputScenario() {
  const workspace = scenarioWorkspace("large-output");
  const reportPath = path.join(workspace, "large-output-report.md");
  const agent = writeAgent(
    workspace,
    "large-output-agent.mjs",
    [
      "console.log('ONPATH_COMMAND_START pnpm test large-output');",
      "for (let i = 0; i < 1800; i += 1) {",
      "  console.log(`FAIL durability-large-line-${i} Expected status 401, received 200 ${'x'.repeat(96)}`);",
      "}",
      "console.log('ONPATH_COMMAND_END exit=1');",
      "process.exit(1);",
      ""
    ].join("\n")
  );
  runCli(
    [
      "run",
      "--threshold",
      "4",
      "--cwd",
      workspace,
      "--no-file-watch",
      "--report",
      reportPath,
      "--",
      process.execPath,
      agent
    ],
    { expectedStatus: 1, label: "large-output" }
  );
  const inspected = inspectWorkspace(workspace);
  const endedEvents = inspected.events.filter(
    (event) => event.type === "command.ended"
  );
  const longestExcerpt = Math.max(
    ...endedEvents.map((event) => event.payload.failureExcerpt?.length ?? 0)
  );
  assertCondition(
    longestExcerpt <= 500,
    "failure excerpt exceeded the documented 500 char boundary",
    String(longestExcerpt)
  );
  const reportText = readFileSync(reportPath, "utf8");
  assertCondition(
    statSync(reportPath).size < 200_000,
    "default report grew unexpectedly large",
    String(statSync(reportPath).size)
  );
  assertCondition(
    !reportText.includes("durability-large-line-1799") &&
      !reportText.includes("Expected status 401, received 200"),
    "default report included raw large terminal output",
    reportText
  );
  return scenarioSummary("large-output", workspace, inspected, [
    "Default report remained metadata/hash based.",
    `Longest stored failure excerpt: ${longestExcerpt} chars.`
  ]);
}

async function runRepeatedEditScenario() {
  const workspace = scenarioWorkspace("rapid-file-edits");
  const agent = writeAgent(
    workspace,
    "rapid-file-edits-agent.mjs",
    [
      "import { mkdirSync, writeFileSync } from 'node:fs';",
      "const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
      "mkdirSync('src', { recursive: true });",
      "for (let i = 0; i < 6; i += 1) {",
      "  console.log('ONPATH_COMMAND_START pnpm test src/flaky.test.ts');",
      "  console.log('Expected true, received false');",
      "  console.log('ONPATH_COMMAND_END exit=1');",
      "  writeFileSync('src/flaky.ts', `attempt ${i}\\n`, 'utf8');",
      "  await wait(220);",
      "}",
      "await wait(500);",
      "process.exit(1);",
      ""
    ].join("\n")
  );
  runCli(
    [
      "run",
      "--threshold",
      "4",
      "--time-budget",
      "1ms",
      "--cwd",
      workspace,
      "--",
      process.execPath,
      agent
    ],
    { expectedStatus: 1, label: "rapid-file-edits" }
  );
  const inspected = inspectWorkspace(workspace);
  assertIncludes(inspected.findingIds, "repeated-file-edit");
  assertIncludes(inspected.findingIds, "no-progress-session");
  return scenarioSummary("rapid-file-edits", workspace, inspected, [
    "File watcher events flushed before session close."
  ]);
}

async function runInterruptedScenario() {
  const workspace = scenarioWorkspace("interrupted-child");
  const agent = writeAgent(
    workspace,
    "interrupted-child-agent.mjs",
    [
      "const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
      "console.log('ONPATH_COMMAND_START node interrupted-child');",
      "setTimeout(() => process.kill(process.pid, 'SIGTERM'), 100);",
      "await wait(5000);",
      ""
    ].join("\n")
  );
  runCli(
    [
      "run",
      "--cwd",
      workspace,
      "--no-file-watch",
      "--",
      process.execPath,
      agent
    ],
    {
      expectedStatus: 1,
      label: "interrupted-child",
      env: {
        ONPATH_DISABLE_PTY: "1"
      }
    }
  );
  const inspected = inspectWorkspace(workspace);
  assertCondition(
    inspected.sessions[0]?.status === "failed" &&
      inspected.sessionEnded?.payload.exitCode === null,
    "interrupted child did not produce failed session with null exit",
    inspected
  );
  return scenarioSummary("interrupted-child", workspace, inspected, [
    "Signal termination produced a closed failed session and report."
  ]);
}

async function runNonZeroScenario() {
  const workspace = scenarioWorkspace("non-zero");
  const agent = writeAgent(
    workspace,
    "non-zero-agent.mjs",
    [
      "console.log('ONPATH_COMMAND_START node non-zero');",
      "console.log('explicit non-zero exit');",
      "console.log('ONPATH_COMMAND_END exit=7');",
      "process.exit(7);",
      ""
    ].join("\n")
  );
  runCli(
    [
      "run",
      "--cwd",
      workspace,
      "--no-file-watch",
      "--",
      process.execPath,
      agent
    ],
    { expectedStatus: 7, label: "non-zero" }
  );
  const inspected = inspectWorkspace(workspace);
  assertCondition(
    inspected.sessionEnded?.payload.exitCode === 7 &&
      inspected.sessions[0]?.status === "failed",
    "non-zero child exit was not recorded",
    inspected
  );
  return scenarioSummary("non-zero", workspace, inspected, [
    "Explicit non-zero exit propagated and persisted."
  ]);
}

async function runConcurrentScenario() {
  const workspace = scenarioWorkspace("concurrent");
  const first = writeConcurrentAgent(workspace, "first");
  const second = writeConcurrentAgent(workspace, "second");
  const runs = await Promise.all([
    runCliAsync(
      [
        "run",
        "--cwd",
        workspace,
        "--no-file-watch",
        "--report",
        path.join(workspace, "first-report.md"),
        "--",
        process.execPath,
        first
      ],
      "concurrent-first"
    ),
    runCliAsync(
      [
        "run",
        "--cwd",
        workspace,
        "--no-file-watch",
        "--report",
        path.join(workspace, "second-report.md"),
        "--",
        process.execPath,
        second
      ],
      "concurrent-second"
    )
  ]);
  for (const result of runs) {
    assertCondition(
      result.status === 0,
      "concurrent monitored session failed",
      JSON.stringify(result, null, 2)
    );
  }
  const inspected = inspectWorkspace(workspace, 5);
  assertCondition(
    inspected.sessions.length === 2,
    "concurrent workspace did not persist both sessions",
    JSON.stringify(inspected.sessions, null, 2)
  );
  assertCondition(
    inspected.reports.length === 2,
    "concurrent workspace did not persist both reports",
    JSON.stringify(inspected.reports, null, 2)
  );
  return scenarioSummary("concurrent", workspace, inspected, [
    "Two monitored sessions wrote to the same workspace database concurrently."
  ]);
}

async function runSqliteBusyScenario(workspace) {
  const databasePath = path.join(workspace, ".onpath", "events.sqlite");
  assertCondition(existsSync(databasePath), "sqlite-busy database missing");
  const lock = new EventStore({ databasePath });
  lock.db.exec("BEGIN EXCLUSIVE");
  const statusPromise = runCliAsync(
    ["status", "--db", databasePath, "--json"],
    "sqlite-busy-status"
  );
  await wait(300);
  lock.db.exec("COMMIT");
  lock.close();
  const result = await statusPromise;
  assertCondition(
    result.status === 0,
    "status did not wait through transient SQLite lock",
    JSON.stringify(result, null, 2)
  );
  const parsed = JSON.parse(result.stdout);
  assertCondition(
    parsed.sessions?.total === 2,
    "status after SQLite lock did not read expected sessions",
    result.stdout
  );
  const inspected = inspectWorkspace(workspace, 5);
  return scenarioSummary("sqlite-busy", workspace, inspected, [
    "Reader waited for a transient exclusive lock and returned status."
  ]);
}

async function runDirectProcessFallbackScenario() {
  const workspace = scenarioWorkspace("direct-process-fallback");
  const events = [];
  const result = await runTerminalCommand({
    sessionId: "ses_direct_process_fallback",
    command: [
      process.execPath,
      "-e",
      "console.log('ONPATH_COMMAND_START node direct'); console.log('direct fallback ok'); console.log('ONPATH_COMMAND_END exit=0')"
    ],
    cwd: workspace,
    usePty: false,
    onEvent(event) {
      events.push(event);
    }
  });
  assertCondition(
    result.usedPty === false && result.exitCode === 0,
    "direct process fallback did not run without PTY",
    JSON.stringify(result, null, 2)
  );
  assertCondition(
    events.some((event) => event.type === "command.ended"),
    "direct process fallback did not emit command.ended"
  );
  return {
    name: "direct-process-fallback",
    status: "passed",
    workspace,
    sessionCount: 0,
    findings: [],
    notes: ["Terminal wrapper ran with usePty=false and emitted events."]
  };
}

function writeConcurrentAgent(workspace, name) {
  return writeAgent(
    workspace,
    `${name}-concurrent-agent.mjs`,
    [
      "const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
      `console.log('ONPATH_COMMAND_START node concurrent ${name}');`,
      "await wait(400);",
      `console.log('concurrent ${name} done');`,
      "console.log('ONPATH_COMMAND_END exit=0');",
      "process.exit(0);",
      ""
    ].join("\n")
  );
}

function scenarioWorkspace(name) {
  const workspace = path.join(workspaceRoot, name);
  rmSync(workspace, { recursive: true, force: true });
  mkdirSync(workspace, { recursive: true });
  writeFileSync(
    path.join(workspace, "package.json"),
    `${JSON.stringify({ name: `onpath-durability-${name}`, private: true }, null, 2)}\n`,
    "utf8"
  );
  return workspace;
}

function writeAgent(workspace, name, text) {
  const filePath = path.join(workspace, name);
  writeFileSync(filePath, text, "utf8");
  return filePath;
}

function runCli(args, options = {}) {
  const result = run(process.execPath, [cliPath, ...args], {
    cwd: options.cwd ?? root,
    env: options.env
  });
  const expected = options.expectedStatus ?? 0;
  assertCondition(
    result.status === expected,
    `${options.label ?? "onpath"} exited ${result.status}, expected ${expected}`,
    [result.stdout, result.stderr].filter(Boolean).join("\n")
  );
  return result;
}

function runCliAsync(args, label) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: root,
      env: {
        ...process.env,
        FORCE_COLOR: "0",
        NO_COLOR: "1"
      },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (status) => {
      const result = { status, stdout, stderr };
      transcript.push(
        [
          `$ ${sanitize([process.execPath, cliPath, ...args].join(" "))}`,
          `status=${status ?? "unknown"}`,
          sanitize(stdout).trim(),
          sanitize(stderr).trim()
        ]
          .filter(Boolean)
          .join("\n")
      );
      resolve({ label, ...result });
    });
  });
}

function runRequired(label, command, args, options = {}) {
  const result = run(command, args, options);
  assertCondition(
    result.status === 0,
    `${label} failed`,
    [result.stdout, result.stderr].filter(Boolean).join("\n")
  );
  return result;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    env: {
      ...process.env,
      FORCE_COLOR: "0",
      NO_COLOR: "1",
      ...(options.env ?? {})
    },
    stdio: options.stdio ?? "pipe"
  });
  transcript.push(
    [
      `$ ${sanitize([command, ...args].join(" "))}`,
      `status=${result.status ?? "unknown"}`,
      sanitize(result.stdout ?? "").trim(),
      sanitize(result.stderr ?? "").trim()
    ]
      .filter(Boolean)
      .join("\n")
  );
  return result;
}

function inspectWorkspace(workspace, limit = 1) {
  const databasePath = path.join(workspace, ".onpath", "events.sqlite");
  assertCondition(
    existsSync(databasePath),
    `database missing for ${workspace}`
  );
  const store = new EventStore({ databasePath });
  try {
    const sessions = store.listSessions(limit);
    const events = sessions.flatMap((session) => store.listEvents(session.id));
    const findings = sessions.flatMap((session) =>
      store.listFindings(session.id)
    );
    const reports = sessions.flatMap((session) =>
      store.listReports(session.id)
    );
    return {
      databasePath,
      sessions,
      events,
      findings,
      reports,
      findingIds: findings.map((finding) => finding.detectorId),
      sessionEnded: events.find((event) => event.type === "session.ended")
    };
  } finally {
    store.close();
  }
}

function scenarioSummary(name, workspace, inspected, notes = []) {
  return {
    name,
    status: "passed",
    workspace,
    sessionCount: inspected.sessions.length,
    findings: [...new Set(inspected.findingIds)].sort(),
    notes
  };
}

function assertIncludes(items, item) {
  assertCondition(
    items.includes(item),
    `expected ${item}`,
    JSON.stringify(items, null, 2)
  );
}

function assertCondition(condition, message, details = "") {
  if (condition) {
    return;
  }
  if (details) {
    console.error(
      typeof details === "string" ? details : JSON.stringify(details)
    );
  }
  console.error(`Durability verification failed: ${message}`);
  process.exit(1);
}

function wait(ms) {
  return delay(ms);
}

function sanitize(text) {
  return String(text)
    .replaceAll(root, "<repo>")
    .replace(/\/Users\/[^\s"'`)]+/gu, "<user-path>")
    .replace(/\/root\/[^\s"'`)]+/gu, "<root-path>")
    .replace(/\/home\/[^/\s"'`)]+\/[^\s"'`)]+/gu, "<home-path>")
    .replace(/\/private\/var\/folders\/[^\s"'`)]+/gu, "<tmp-path>")
    .replace(/\/var\/folders\/[^\s"'`)]+/gu, "<tmp-path>")
    .replace(/\/tmp\/onpath-[^\s"'`)]+/gu, "<tmp-path>")
    .replace(/[A-Za-z]:\\\\[^\s"'`)]+/gu, "<windows-path>")
    .replace(
      /\b(?:api[_-]?key|token|secret|password)\s*[:=]\s*[^,\s"'}]+/giu,
      "<redacted-secret>"
    );
}
