#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureCwd = path.join(root, "examples", "stuck-loop-fixture");
const artifactDir = path.join(root, "artifacts", "phase-3");
const dataDir = path.join(fixtureCwd, ".onpath");
const reportPath = path.join(artifactDir, "session-report.md");
const transcriptPath = path.join(artifactDir, "transcript.txt");
const verificationPath = path.join(artifactDir, "verification.json");
const commandLabel = "node test/auth-status.test.mjs";

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      FORCE_COLOR: "0",
      NO_COLOR: "1"
    },
    ...options
  });
}

function fail(message, details = "") {
  if (details) {
    console.error(details);
  }
  console.error(`Phase 3 demo verification failed: ${message}`);
  process.exit(1);
}

function assertCondition(condition, message, details = "") {
  if (!condition) {
    fail(message, details);
  }
}

function transcriptOutput(value) {
  return redactTranscript(value.replace(/\r\n?/gu, "\n")).trimEnd();
}

function redactTranscript(value) {
  return value
    .replace(
      /Expected status 401, received 200/gu,
      "[failure-excerpt-redacted]"
    )
    .replace(/FAIL\s+test\/auth-status\.test\.mjs/gu, "FAIL [path-redacted]")
    .replace(/test\/auth-status\.test\.mjs/gu, "[path-redacted]")
    .replace(/scripts\/stuck-agent\.mjs/gu, "[path-redacted]")
    .replace(/src\/auth\/session\.test\.ts/gu, "[path-redacted]");
}

function directFixtureRun() {
  return run(process.execPath, ["test/auth-status.test.mjs"], {
    cwd: fixtureCwd
  });
}

rmSync(dataDir, { force: true, recursive: true });
rmSync(artifactDir, { force: true, recursive: true });
mkdirSync(artifactDir, { recursive: true });

const directFirst = directFixtureRun();
const directSecond = directFixtureRun();
const directFirstOutput = `${directFirst.stdout}${directFirst.stderr}`;
const directSecondOutput = `${directSecond.stdout}${directSecond.stderr}`;

assertCondition(
  directFirst.status === 1 && directSecond.status === 1,
  "fixture test must fail deterministically",
  directFirstOutput
);
assertCondition(
  directFirstOutput === directSecondOutput,
  "fixture output changed between direct runs",
  `First:\n${directFirstOutput}\nSecond:\n${directSecondOutput}`
);
assertCondition(
  directFirstOutput.includes("Expected status 401, received 200"),
  "fixture failure excerpt is missing"
);

const buildResult = run("pnpm", ["build"], { stdio: "inherit" });
assertCondition(buildResult.status === 0, "workspace build failed");

const cliPath = path.join(root, "packages", "cli", "dist", "index.js");
const displayCommand = [
  "node",
  "packages/cli/dist/index.js",
  "run",
  "--threshold",
  "4",
  "--mode",
  "warn",
  "--report",
  "artifacts/phase-3/session-report.md",
  "--cwd",
  "examples/stuck-loop-fixture",
  "--no-file-watch",
  "--",
  "node",
  "scripts/stuck-agent.mjs"
];
const demoArgs = [
  cliPath,
  "run",
  "--threshold",
  "4",
  "--mode",
  "warn",
  "--report",
  reportPath,
  "--cwd",
  fixtureCwd,
  "--no-file-watch",
  "--",
  "node",
  "scripts/stuck-agent.mjs"
];
const demoResult = run(process.execPath, demoArgs);
const transcript = [
  "# OnPath Phase 3 Demo Transcript",
  "",
  `Command: ${redactTranscript(displayCommand.join(" "))}`,
  `Exit code: ${demoResult.status ?? "unknown"}`,
  "",
  "## stdout",
  "",
  transcriptOutput(demoResult.stdout),
  "",
  "## stderr",
  "",
  transcriptOutput(demoResult.stderr),
  ""
].join("\n");

writeFileSync(transcriptPath, `${transcript}\n`, "utf8");

assertCondition(
  demoResult.status === 1,
  "OnPath demo should preserve the failing stand-in exit code",
  transcript
);
assertCondition(
  demoResult.stdout.includes("ONPATH_COMMAND_START"),
  "stand-in command markers were not emitted",
  transcript
);
assertCondition(
  demoResult.stderr.includes("OnPath: possible stuck loop detected"),
  "OnPath warning was not emitted",
  transcript
);
assertCondition(
  demoResult.stderr.includes("Finding type: repeated-command"),
  "repeated command warning was not emitted",
  transcript
);
assertCondition(
  demoResult.stderr.includes("Finding type: repeated-failure-output"),
  "repeated failure warning was not emitted",
  transcript
);
assertCondition(
  demoResult.stderr.includes("Suggested recovery prompt hash:"),
  "recovery prompt hash was not emitted",
  transcript
);
assertCondition(existsSync(reportPath), "Markdown report was not written");

const report = readFileSync(reportPath, "utf8");
assertCondition(
  report.includes("Repeated command detected") &&
    report.includes("Repeated failure output detected"),
  "report is missing detector findings",
  report
);
assertCondition(
  report.includes("Failure excerpt hash:"),
  "report is missing the failure excerpt hash",
  report
);
assertCondition(
  report.includes("Recovery prompt hash:"),
  "report is missing the recovery prompt hash",
  report
);

const { EventStore } = await import(
  pathToFileURL(path.join(root, "packages", "event-store", "dist", "index.js"))
    .href
);
const store = new EventStore({
  databasePath: path.join(dataDir, "events.sqlite")
});

try {
  const sessions = store.db.prepare("select id from sessions").all();
  assertCondition(sessions.length === 1, "expected exactly one demo session");

  const sessionId = sessions[0].id;
  const events = store.listEvents(sessionId);
  const findings = store.listFindings(sessionId);
  const reports = store.listReports(sessionId);
  const started = events.filter(
    (event) =>
      event.type === "command.started" &&
      event.payload.commandText === commandLabel
  );
  const commandHash = started[0]?.payload.commandHash;
  const ended = events.filter(
    (event) =>
      event.type === "command.ended" &&
      event.payload.commandHash === commandHash &&
      event.payload.exitCode === 1
  );
  const outputSignatures = new Set(
    ended.map((event) => event.payload.outputSignature)
  );
  const detectorIds = new Set(findings.map((finding) => finding.detectorId));

  assertCondition(started.length === 4, "expected four marked command starts");
  assertCondition(ended.length === 4, "expected four marked command endings");
  assertCondition(
    outputSignatures.size === 1,
    "expected one unchanged failure signature"
  );
  assertCondition(
    detectorIds.has("repeated-command"),
    "missing repeated command finding"
  );
  assertCondition(
    detectorIds.has("repeated-failure-output"),
    "missing repeated failure finding"
  );
  assertCondition(reports.length === 1, "expected one persisted report");

  writeFileSync(
    verificationPath,
    `${JSON.stringify(
      {
        status: "passed",
        sessionId,
        command: commandLabel,
        commandStarts: started.length,
        commandEnds: ended.length,
        unchangedFailureSignatures: outputSignatures.size,
        findings: [...detectorIds],
        eventCount: events.length,
        report: path.relative(root, reportPath),
        transcript: path.relative(root, transcriptPath)
      },
      null,
      2
    )}\n`,
    "utf8"
  );
} finally {
  store.close();
}

console.log("Phase 3 demo OK");
console.log(`Report: ${path.relative(root, reportPath)}`);
console.log(`Transcript: ${path.relative(root, transcriptPath)}`);
console.log(`Verification: ${path.relative(root, verificationPath)}`);
