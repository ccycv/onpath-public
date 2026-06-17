import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import net from "node:net";
import path from "node:path";
import process from "node:process";

import {
  type AdapterProcessControl,
  adapterForDetection,
  resolveAdapter
} from "@onpath/adapters";
import {
  type DetectorFindingPayload,
  type OnPathEvent,
  createEvent,
  createId,
  hashJson,
  hashString
} from "@onpath/core";
import { formatFindingWarning, runDetectors } from "@onpath/detectors";
import { EventStore } from "@onpath/event-store";
import { type OnPathFileWatcher, startFileWatcher } from "@onpath/file-watcher";
import {
  type PolicyBundle,
  createPolicyBundle,
  createPolicyDecisionEvent,
  evaluatePolicyDecision
} from "@onpath/policy-engine";
import { generateMarkdownReport } from "@onpath/reporter";

export type RunMode = "warn" | "pause" | "block";
export type DaemonMode = "auto" | "require" | "off";

export type DaemonRunConfig = {
  command: string[];
  threshold: number;
  timeBudgetMs?: number;
  watchIntervalMs?: number;
  mode: RunMode;
  policyCliAction?: RunMode;
  reportPath?: string;
  cwd: string;
  agentName?: string;
  fileWatch: boolean;
  redactPaths: boolean;
  includeRawLocalData?: boolean;
  noInteractive?: boolean;
  quiet?: boolean;
  json: boolean;
  policyPath?: string;
  userPolicyPath?: string;
  teamPolicyPath?: string;
  bypassReason?: string;
};

export type OnPathIo = {
  stdout: Pick<NodeJS.WriteStream, "write">;
  stderr: Pick<NodeJS.WriteStream, "write">;
  clipboardWriter?: (text: string) => {
    ok: boolean;
    tool?: string;
    message?: string;
  };
  stdin?: {
    isTTY?: boolean;
    setRawMode?: (mode: boolean) => void;
    resume?: () => void;
    pause?: () => void;
    once: (
      event: "data",
      listener: (chunk: Buffer | string) => void
    ) => unknown;
  };
};

export type DaemonRuntimeState = {
  schemaVersion: 2;
  protocolVersion: 1;
  state: "running";
  mode: "local-daemon";
  cwd: string;
  pid: number;
  startedAt: string;
  heartbeatAt: string;
  socketPath: string;
  remoteContacted: false;
  ownsSessions: true;
};

export type DaemonStatus = {
  state: "running" | "not-running" | "stale" | "legacy-marker" | "unsupported";
  mode: "local-daemon" | "source-build-local" | "unsupported";
  healthy: boolean;
  cwd: string;
  dataDir: string;
  statePath: string;
  socketPath: string;
  pid?: number;
  startedAt?: string;
  heartbeatAt?: string;
  remoteContacted: false;
  ownsSessions: boolean;
  message: string;
};

export type DaemonStartResult = {
  status: DaemonStatus;
  started: boolean;
  foreground: boolean;
};

export type DaemonStopResult = {
  status: DaemonStatus;
  stopped: boolean;
};

type DaemonRequest =
  | { type: "run"; config: DaemonRunConfig }
  | { type: "status" }
  | { type: "stop" };

type DaemonResponse =
  | { type: "ready"; status: DaemonStatus }
  | { type: "stdout"; chunk: string }
  | { type: "stderr"; chunk: string }
  | { type: "result"; exitCode: number | null }
  | { type: "status"; status: DaemonStatus }
  | { type: "stopped"; status: DaemonStatus }
  | { type: "error"; message: string };

const DAEMON_STATE_FILE = "daemon-state.json";
const DAEMON_SOCKET_FILE = "daemon.sock";
const DAEMON_HEARTBEAT_MS = 1000;
const DAEMON_STALE_MS = 15000;
const DAEMON_START_TIMEOUT_MS = 10000;
const POLICY_BLOCK_EXIT_CODE = 4;
const POLICY_STOP_EXIT_CODE = 5;

export function daemonPaths(cwdInput: string): {
  cwd: string;
  dataDir: string;
  statePath: string;
  socketPath: string;
} {
  const cwd = path.resolve(cwdInput);
  const dataDir = path.join(cwd, ".onpath");
  return {
    cwd,
    dataDir,
    statePath: path.join(dataDir, DAEMON_STATE_FILE),
    socketPath: path.join(dataDir, DAEMON_SOCKET_FILE)
  };
}

export function getDaemonStatus(cwdInput: string): DaemonStatus {
  const paths = daemonPaths(cwdInput);
  if (process.platform === "win32") {
    return {
      state: "unsupported",
      mode: "unsupported",
      healthy: false,
      ...paths,
      remoteContacted: false,
      ownsSessions: false,
      message: "The OnPath daemon is postponed on Windows."
    };
  }

  const rawState = readRawDaemonState(paths.statePath);
  if (!rawState) {
    return {
      state: "not-running",
      mode: "local-daemon",
      healthy: false,
      ...paths,
      remoteContacted: false,
      ownsSessions: false,
      message: "No OnPath daemon state was found."
    };
  }

  if (isLegacyDaemonMarker(rawState)) {
    return {
      state: "legacy-marker",
      mode: "source-build-local",
      healthy: false,
      ...paths,
      pid: rawState.pid,
      startedAt: rawState.startedAt,
      remoteContacted: false,
      ownsSessions: false,
      message:
        "A legacy source-build daemon marker exists, but no daemon owns sessions."
    };
  }

  if (!isDaemonRuntimeState(rawState)) {
    return {
      state: "stale",
      mode: "local-daemon",
      healthy: false,
      ...paths,
      remoteContacted: false,
      ownsSessions: false,
      message: "The daemon state file is invalid."
    };
  }

  const pidAlive = isProcessAlive(rawState.pid);
  const heartbeatAgeMs = Date.now() - Date.parse(rawState.heartbeatAt);
  const socketExists = existsSync(rawState.socketPath);
  const healthy =
    pidAlive &&
    socketExists &&
    Number.isFinite(heartbeatAgeMs) &&
    heartbeatAgeMs <= DAEMON_STALE_MS;

  return {
    state: healthy ? "running" : "stale",
    mode: "local-daemon",
    healthy,
    ...paths,
    pid: rawState.pid,
    startedAt: rawState.startedAt,
    heartbeatAt: rawState.heartbeatAt,
    remoteContacted: false,
    ownsSessions: healthy,
    message: healthy
      ? "The OnPath daemon is running and owns local sessions."
      : "The OnPath daemon state is stale."
  };
}

export async function startDaemonDetached(options: {
  cwd: string;
  cliEntrypoint: string;
}): Promise<DaemonStartResult> {
  const initialStatus = getDaemonStatus(options.cwd);
  if (initialStatus.healthy) {
    return {
      status: initialStatus,
      started: false,
      foreground: false
    };
  }

  cleanupDaemonFiles(options.cwd);
  const child = spawn(
    process.execPath,
    [
      options.cliEntrypoint,
      "daemon",
      "start",
      "--foreground",
      "--cwd",
      path.resolve(options.cwd)
    ],
    {
      cwd: path.resolve(options.cwd),
      detached: true,
      stdio: "ignore",
      env: { ...process.env, ONPATH_DAEMON_FOREGROUND: "1" }
    }
  );
  child.unref();

  const status = await waitForDaemonStatus(options.cwd);
  return {
    status,
    started: true,
    foreground: false
  };
}

export async function serveDaemon(options: {
  cwd: string;
  onReady?: (status: DaemonStatus) => void;
}): Promise<void> {
  const paths = daemonPaths(options.cwd);
  if (process.platform === "win32") {
    throw new Error("The OnPath daemon is postponed on Windows.");
  }

  mkdirSync(paths.dataDir, { recursive: true });
  unlinkIfExists(paths.socketPath);

  const startedAt = new Date().toISOString();
  const server = net.createServer((socket) => {
    let pending = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      pending += String(chunk);
      let newlineIndex = pending.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = pending.slice(0, newlineIndex);
        pending = pending.slice(newlineIndex + 1);
        void handleDaemonLine(line, socket, server, paths.cwd);
        newlineIndex = pending.indexOf("\n");
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(paths.socketPath, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const writeState = (): void => {
    try {
      writeDaemonState(paths, startedAt);
    } catch {
      server.close();
    }
  };
  writeState();
  options.onReady?.(getDaemonStatus(paths.cwd));
  const heartbeat = setInterval(writeState, DAEMON_HEARTBEAT_MS);

  const shutdown = (): void => {
    clearInterval(heartbeat);
    server.close();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await new Promise<void>((resolve) => {
    server.once("close", resolve);
  });

  cleanupDaemonFiles(paths.cwd);
}

export async function runSessionViaDaemon(
  config: DaemonRunConfig,
  io: OnPathIo = process
): Promise<number | null> {
  const status = getDaemonStatus(config.cwd);
  if (!status.healthy) {
    throw new Error(status.message);
  }

  return await sendDaemonRequest(config.cwd, { type: "run", config }, (msg) => {
    if (msg.type === "stdout") {
      io.stdout.write(msg.chunk);
    } else if (msg.type === "stderr") {
      io.stderr.write(msg.chunk);
    }
  });
}

export async function stopDaemon(cwd: string): Promise<DaemonStopResult> {
  const before = getDaemonStatus(cwd);
  if (before.healthy) {
    try {
      await sendDaemonRequest(cwd, { type: "stop" });
    } catch {
      if (before.pid) {
        try {
          process.kill(before.pid, "SIGTERM");
        } catch {
          // Best-effort cleanup below reports the final state.
        }
      }
    }
  }
  cleanupDaemonFiles(cwd);
  return {
    status: getDaemonStatus(cwd),
    stopped:
      before.healthy ||
      before.state === "stale" ||
      before.state === "legacy-marker"
  };
}

export async function runLocalSession(
  config: DaemonRunConfig,
  io: OnPathIo = process,
  options: { source?: "cli" | "daemon"; startedBy?: "run" | "daemon" } = {}
): Promise<number | null> {
  const eventSource = options.source ?? "cli";
  const startedBy = options.startedBy ?? "run";
  const sessionId = createId("ses");
  const startedAt = new Date().toISOString();
  const dataDir = path.join(config.cwd, ".onpath");
  const reportPath =
    config.reportPath ?? path.join(dataDir, "reports", `${sessionId}.md`);
  mkdirSync(dataDir, { recursive: true });

  const store = new EventStore({
    databasePath: path.join(dataDir, "events.sqlite")
  });
  const adapterDetection = resolveAdapter(config.command, config.agentName);
  const adapter = adapterForDetection(adapterDetection);
  const events: OnPathEvent[] = [];
  const findings: DetectorFindingPayload[] = [];
  const emittedFindingKeys = new Set<string>();
  const policyBundles = loadPolicyBundles(config);
  let blockedByPolicy = false;
  let stoppedByUser = false;
  let watcher: OnPathFileWatcher | undefined;
  let detectionTimer: NodeJS.Timeout | undefined;
  let detectionInterval: NodeJS.Timeout | undefined;
  const interventionController = new AbortController();
  let terminalControl: AdapterProcessControl | undefined;
  let detectionQueue = Promise.resolve();

  const appendEvent = async (event: OnPathEvent): Promise<void> => {
    store.appendEvent(event);
    events.push(event);

    if (shouldRunLiveDetection(event)) {
      await queueDetectionPass();
    }
  };

  await appendEvent(
    createEvent({
      sessionId,
      type: "session.started",
      source: eventSource,
      occurredAt: startedAt,
      payload: {
        cwd: config.cwd,
        command: config.command,
        agentName: adapterDetection.agentName,
        adapterName: adapterDetection.adapterName,
        startedBy,
        configHash: hashJson({
          ...config,
          adapter: adapterDetection
        })
      }
    })
  );

  if (config.fileWatch) {
    try {
      watcher = await startFileWatcher({
        sessionId,
        cwd: config.cwd,
        redactPaths: config.redactPaths,
        onEvent: appendEvent
      });
    } catch (error) {
      await appendEvent(
        createEvent({
          sessionId,
          type: "terminal.output",
          source: "watcher",
          payload: {
            stream: "stderr",
            text: `OnPath file watcher disabled: ${String(error)}`,
            redacted: true
          }
        })
      );
    }
  }

  if (config.watchIntervalMs !== undefined) {
    detectionInterval = setInterval(() => {
      void queueDetectionPass();
    }, config.watchIntervalMs);
    detectionInterval.unref?.();
  }

  if (
    config.timeBudgetMs !== undefined &&
    config.watchIntervalMs === undefined
  ) {
    detectionTimer = setTimeout(() => {
      void queueDetectionPass();
    }, config.timeBudgetMs);
    detectionTimer.unref?.();
  }

  const result = await adapter.start({
    sessionId,
    command: config.command,
    cwd: config.cwd,
    signal: interventionController.signal,
    onControl: (control) => {
      terminalControl = control;
    },
    onEvent: appendEvent,
    onOutput: (stream, chunk) => {
      if (config.quiet || config.json) {
        return;
      }
      if (stream === "stderr") {
        io.stderr.write(chunk);
      } else {
        io.stdout.write(chunk);
      }
    }
  });

  if (detectionTimer) {
    clearTimeout(detectionTimer);
  }
  if (detectionInterval) {
    clearInterval(detectionInterval);
  }
  await watcher?.close();
  await queueDetectionPass();
  const endedAt = new Date().toISOString();
  const stoppedByIntervention = hasInterventionResolution(events, "stopped");
  const blockedByIntervention = hasInterventionResolution(events, "blocked");
  const exitCode =
    stoppedByUser || stoppedByIntervention
      ? POLICY_STOP_EXIT_CODE
      : blockedByPolicy || blockedByIntervention
        ? POLICY_BLOCK_EXIT_CODE
        : result.exitCode;
  await appendEvent(
    createEvent({
      sessionId,
      type: "session.ended",
      source: eventSource,
      occurredAt: endedAt,
      payload: {
        exitCode,
        elapsedMs: result.elapsedMs,
        status: exitCode === 0 ? "completed" : "failed"
      }
    })
  );

  await queueDetectionPass();

  const report = await generateMarkdownReport({
    sessionId,
    cwd: config.cwd,
    command: config.command,
    events,
    findings,
    reportPath,
    startedAt,
    endedAt,
    exitCode,
    redactPaths: config.redactPaths,
    includeRawLocalData: config.includeRawLocalData,
    source: eventSource
  });
  await appendEvent(report.event);
  store.close();

  if (stoppedByUser || stoppedByIntervention) {
    return POLICY_STOP_EXIT_CODE;
  }

  if (blockedByPolicy || blockedByIntervention) {
    return POLICY_BLOCK_EXIT_CODE;
  }

  return result.exitCode;

  function queueDetectionPass(): Promise<void> {
    detectionQueue = detectionQueue.then(runDetectionPass, runDetectionPass);
    return detectionQueue;
  }

  async function runDetectionPass(): Promise<void> {
    const detected = runDetectors({
      sessionId,
      events,
      config: {
        threshold: config.threshold,
        timeBudgetMs: config.timeBudgetMs
      },
      now: new Date().toISOString()
    });

    for (const finding of detected) {
      const key = findingDedupKey(finding);
      if (
        finding.detectorId === "repeated-failure-output" &&
        [...emittedFindingKeys].some((existing) =>
          existing.startsWith("repeated-failure-output:")
        )
      ) {
        continue;
      }
      if (emittedFindingKeys.has(key)) {
        continue;
      }
      emittedFindingKeys.add(key);
      findings.push(finding);

      const findingEvent = createEvent({
        sessionId,
        type: "detector.finding",
        source: "detector",
        payload: finding
      });
      store.appendEvent(findingEvent);
      events.push(findingEvent);

      const policyDecision = evaluatePolicyDecision({
        finding,
        adapterName: adapterDetection.adapterName,
        policies: policyBundles,
        cliAction: config.policyCliAction,
        bypassReason: config.bypassReason
      });
      const policyEvent = createPolicyDecisionEvent({
        sessionId,
        decision: policyDecision
      });
      store.appendEvent(policyEvent);
      events.push(policyEvent);

      if (
        policyDecision.action === "warn" ||
        policyDecision.action === "pause" ||
        policyDecision.action === "block"
      ) {
        const intervention = createEvent({
          sessionId,
          type: "intervention.requested",
          source: "policy",
          payload: {
            mode: policyDecision.action,
            findingId: finding.findingId,
            message: policyDecision.summary
          }
        });
        store.appendEvent(intervention);
        events.push(intervention);
        if (policyDecision.action === "warn") {
          const resolution = createEvent({
            sessionId,
            type: "intervention.resolved",
            source: "policy",
            payload: {
              findingId: finding.findingId,
              resolution: "continued"
            }
          });
          store.appendEvent(resolution);
          events.push(resolution);
        }
        if (policyDecision.action === "pause") {
          const resolution = await resolvePauseIntervention(
            finding,
            policyDecision.summary
          );
          const resolutionEvent = createEvent({
            sessionId,
            type: "intervention.resolved",
            source: "policy",
            payload: {
              findingId: finding.findingId,
              resolution
            }
          });
          store.appendEvent(resolutionEvent);
          events.push(resolutionEvent);
          if (resolution === "stopped") {
            stoppedByUser = true;
            terminalControl?.resume();
            terminalControl?.terminate("SIGTERM");
            if (!interventionController.signal.aborted) {
              interventionController.abort();
            }
          }
        }
      } else if (
        policyDecision.action === "acknowledge" ||
        policyDecision.action === "bypass"
      ) {
        const resolution = createEvent({
          sessionId,
          type: "intervention.resolved",
          source: "policy",
          payload: {
            findingId: finding.findingId,
            resolution:
              policyDecision.action === "acknowledge" ? "accepted" : "bypassed"
          }
        });
        store.appendEvent(resolution);
        events.push(resolution);
      }

      if (policyDecision.action === "block") {
        blockedByPolicy = true;
        const resolution = createEvent({
          sessionId,
          type: "intervention.resolved",
          source: "policy",
          payload: {
            findingId: finding.findingId,
            resolution: "blocked"
          }
        });
        store.appendEvent(resolution);
        events.push(resolution);
        if (!interventionController.signal.aborted) {
          interventionController.abort();
        }
      }

      if (config.json) {
        io.stdout.write(`${JSON.stringify({ finding, policyDecision })}\n`);
      } else if (
        policyDecision.action === "warn" ||
        policyDecision.action === "pause" ||
        policyDecision.action === "block"
      ) {
        io.stderr.write(
          `${formatFindingWarning(finding, {
            includeRawLocalData: config.includeRawLocalData
          })}\n`
        );
        io.stderr.write(`Policy decision: ${policyDecision.summary}\n`);
        if (finding.recoveryPrompt) {
          io.stderr.write(`${recoveryCommandHint(sessionId, finding)}\n`);
        }
      }
    }
  }

  async function resolvePauseIntervention(
    finding: DetectorFindingPayload,
    policySummary: string
  ): Promise<"accepted" | "continued" | "stopped"> {
    if (config.noInteractive || config.json || !isInteractivePause(io)) {
      return "continued";
    }

    terminalControl?.pause();
    try {
      io.stderr.write(
        [
          "OnPath paused this run.",
          `Policy decision: ${policySummary}`,
          "Choose: [c]ontinue once, [a]cknowledge finding, [p]copy recovery prompt, [r]eprint recovery prompt, [o]show report command, [s]top run",
          "> "
        ].join("\n")
      );

      while (true) {
        const action = await readPauseAction(io);
        if (action === "r") {
          if (finding.recoveryPrompt) {
            io.stderr.write(`\n${finding.recoveryPrompt}\n> `);
          } else {
            io.stderr.write("\nNo local recovery prompt is available.\n> ");
          }
          continue;
        }
        if (action === "p") {
          if (finding.recoveryPrompt) {
            const copied = (io.clipboardWriter ?? writeClipboard)(
              finding.recoveryPrompt
            );
            io.stderr.write(
              copied.ok
                ? `\nCopied recovery prompt locally${copied.tool ? ` with ${copied.tool}` : ""}.\n> `
                : `\nUnable to copy recovery prompt locally${copied.message ? `: ${copied.message}` : "."}\nRun: onpath recovery show --session ${sessionId} --finding ${finding.findingId}\n> `
            );
          } else {
            io.stderr.write("\nNo local recovery prompt is available.\n> ");
          }
          continue;
        }
        if (action === "o") {
          io.stderr.write(
            [
              "",
              `Report command: onpath report ${sessionId}`,
              "The local report is generated when this run ends.",
              "> "
            ].join("\n")
          );
          continue;
        }
        if (action === "a") {
          return "accepted";
        }
        if (action === "s") {
          return "stopped";
        }
        return "continued";
      }
    } finally {
      terminalControl?.resume();
    }
  }
}

function isInteractivePause(io: OnPathIo): boolean {
  return io.stdin?.isTTY === true && typeof io.stdin.once === "function";
}

async function readPauseAction(
  io: OnPathIo
): Promise<"a" | "c" | "o" | "p" | "r" | "s"> {
  const stdin = io.stdin;
  if (!stdin) {
    return "c";
  }

  return await new Promise((resolve) => {
    const previousRaw = enableRawMode(stdin);
    stdin.resume?.();
    stdin.once("data", (chunk) => {
      restoreRawMode(stdin, previousRaw);
      stdin.pause?.();
      const value = String(chunk).trim().toLowerCase()[0];
      if (
        value === "a" ||
        value === "o" ||
        value === "p" ||
        value === "r" ||
        value === "s"
      ) {
        resolve(value);
        return;
      }
      resolve("c");
    });
  });
}

function enableRawMode(
  stdin: NonNullable<OnPathIo["stdin"]>
): boolean | undefined {
  if (!stdin.setRawMode) {
    return undefined;
  }
  try {
    stdin.setRawMode(true);
    return false;
  } catch {
    return undefined;
  }
}

function restoreRawMode(
  stdin: NonNullable<OnPathIo["stdin"]>,
  previousRaw: boolean | undefined
): void {
  if (previousRaw === undefined || !stdin.setRawMode) {
    return;
  }
  try {
    stdin.setRawMode(previousRaw);
  } catch {
    // Ignore TTY teardown races.
  }
}

function shouldRunLiveDetection(event: OnPathEvent): boolean {
  return (
    event.type === "command.ended" ||
    event.type === "terminal.output" ||
    event.type === "file.changed"
  );
}

function recoveryCommandHint(
  sessionId: string,
  finding: DetectorFindingPayload
): string {
  return [
    "Recovery prompt is stored locally.",
    `Show: onpath recovery show --session ${sessionId} --finding ${finding.findingId}`,
    `Copy: onpath recovery copy --session ${sessionId} --finding ${finding.findingId}`,
    `Report: onpath report ${sessionId}`
  ].join("\n");
}

function writeClipboard(text: string): {
  ok: boolean;
  tool?: string;
  message?: string;
} {
  const candidates =
    process.platform === "darwin"
      ? [{ tool: "pbcopy", args: [] }]
      : [
          { tool: "wl-copy", args: [] },
          { tool: "xclip", args: ["-selection", "clipboard"] },
          { tool: "xsel", args: ["--clipboard", "--input"] }
        ];

  for (const candidate of candidates) {
    const result = spawnSync(candidate.tool, candidate.args, {
      input: text,
      encoding: "utf8"
    });
    if (result.status === 0) {
      return { ok: true, tool: candidate.tool };
    }
    if (
      result.error &&
      (result.error as NodeJS.ErrnoException).code !== "ENOENT"
    ) {
      return {
        ok: false,
        tool: candidate.tool,
        message: result.error.message
      };
    }
  }

  return {
    ok: false,
    message:
      process.platform === "darwin"
        ? "pbcopy was not available"
        : "No supported clipboard tool found (wl-copy, xclip, or xsel)"
  };
}

function loadPolicyBundles(
  config: Pick<
    DaemonRunConfig,
    "policyPath" | "userPolicyPath" | "teamPolicyPath"
  >
): PolicyBundle[] {
  const bundles: PolicyBundle[] = [];
  if (config.policyPath) {
    bundles.push(loadPolicyBundle("project", config.policyPath));
  }
  if (config.userPolicyPath) {
    bundles.push(loadPolicyBundle("user", config.userPolicyPath));
  }
  if (config.teamPolicyPath) {
    bundles.push(loadPolicyBundle("team", config.teamPolicyPath));
  }
  return bundles;
}

function loadPolicyBundle(source: PolicyBundle["source"], filePath: string) {
  return createPolicyBundle(
    source,
    JSON.parse(readFileSync(filePath, "utf8")) as unknown
  );
}

function findingDedupKey(finding: DetectorFindingPayload): string {
  if (finding.filePathHash) {
    return `${finding.detectorId}:file:${finding.filePathHash}`;
  }
  if (
    finding.detectorId === "repeated-failure-output" &&
    finding.failureExcerpt
  ) {
    return `${finding.detectorId}:failure:${hashString(canonicalFailureExcerpt(finding.failureExcerpt))}`;
  }
  if (
    finding.detectorId === "repeated-failure-output" &&
    finding.outputSignature
  ) {
    return `${finding.detectorId}:output:${finding.outputSignature}`;
  }
  if (
    finding.detectorId === "time-budget-exceeded" ||
    finding.detectorId === "no-progress-session"
  ) {
    return finding.detectorId;
  }
  return `${finding.detectorId}:${finding.commandHash ?? ""}:${finding.outputSignature ?? ""}`;
}

function canonicalFailureExcerpt(excerpt: string): string {
  return (
    excerpt
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? excerpt
  );
}

function hasInterventionResolution(
  events: OnPathEvent[],
  resolution: "accepted" | "bypassed" | "continued" | "blocked" | "stopped"
): boolean {
  return events.some(
    (event) =>
      event.type === "intervention.resolved" &&
      event.payload.resolution === resolution
  );
}

function writeDaemonState(
  paths: ReturnType<typeof daemonPaths>,
  startedAt: string
): void {
  const state: DaemonRuntimeState = {
    schemaVersion: 2,
    protocolVersion: 1,
    state: "running",
    mode: "local-daemon",
    cwd: paths.cwd,
    pid: process.pid,
    startedAt,
    heartbeatAt: new Date().toISOString(),
    socketPath: paths.socketPath,
    remoteContacted: false,
    ownsSessions: true
  };
  writeFileSync(paths.statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function readRawDaemonState(statePath: string): unknown {
  if (!existsSync(statePath)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(statePath, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function isDaemonRuntimeState(value: unknown): value is DaemonRuntimeState {
  if (!value || typeof value !== "object") {
    return false;
  }
  const state = value as Record<string, unknown>;
  return (
    state.schemaVersion === 2 &&
    state.protocolVersion === 1 &&
    state.state === "running" &&
    state.mode === "local-daemon" &&
    typeof state.cwd === "string" &&
    typeof state.pid === "number" &&
    typeof state.startedAt === "string" &&
    typeof state.heartbeatAt === "string" &&
    typeof state.socketPath === "string" &&
    state.remoteContacted === false &&
    state.ownsSessions === true
  );
}

function isLegacyDaemonMarker(value: unknown): value is {
  schemaVersion: 1;
  state: "ready";
  mode: "source-build-local";
  pid: number;
  startedAt: string;
  remoteContacted: false;
  ownsSessions: false;
} {
  if (!value || typeof value !== "object") {
    return false;
  }
  const state = value as Record<string, unknown>;
  return (
    state.schemaVersion === 1 &&
    state.state === "ready" &&
    state.mode === "source-build-local" &&
    typeof state.pid === "number" &&
    typeof state.startedAt === "string" &&
    state.remoteContacted === false &&
    state.ownsSessions === false
  );
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function cleanupDaemonFiles(cwd: string): void {
  const paths = daemonPaths(cwd);
  unlinkIfExists(paths.socketPath);
  unlinkIfExists(paths.statePath);
}

function unlinkIfExists(filePath: string): void {
  try {
    unlinkSync(filePath);
  } catch {
    // Missing files are normal during cleanup.
  }
}

async function waitForDaemonStatus(cwd: string): Promise<DaemonStatus> {
  const startedAt = Date.now();
  let status = getDaemonStatus(cwd);
  while (!status.healthy && Date.now() - startedAt < DAEMON_START_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    status = getDaemonStatus(cwd);
  }
  if (!status.healthy) {
    throw new Error(status.message);
  }
  return status;
}

async function sendDaemonRequest(
  cwd: string,
  request: DaemonRequest,
  onMessage?: (message: DaemonResponse) => void
): Promise<number | null> {
  const status = getDaemonStatus(cwd);
  if (!status.healthy) {
    throw new Error(status.message);
  }

  return await new Promise<number | null>((resolve, reject) => {
    const socket = net.createConnection(status.socketPath);
    let pending = "";
    let settled = false;

    const settle = (result: number | null): void => {
      if (!settled) {
        settled = true;
        socket.end();
        resolve(result);
      }
    };

    socket.setEncoding("utf8");
    socket.on("connect", () => {
      socket.write(`${JSON.stringify(request)}\n`);
    });
    socket.on("data", (chunk) => {
      pending += String(chunk);
      let newlineIndex = pending.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = pending.slice(0, newlineIndex);
        pending = pending.slice(newlineIndex + 1);
        const message = parseDaemonResponse(line);
        if (!message) {
          newlineIndex = pending.indexOf("\n");
          continue;
        }
        onMessage?.(message);
        if (message.type === "result") {
          settle(message.exitCode);
        } else if (message.type === "stopped") {
          settle(0);
        } else if (message.type === "status") {
          settle(0);
        } else if (message.type === "error") {
          settled = true;
          socket.end();
          reject(new Error(message.message));
        }
        newlineIndex = pending.indexOf("\n");
      }
    });
    socket.on("error", (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
    socket.on("close", () => {
      if (!settled && request.type !== "run") {
        resolve(0);
      } else if (!settled) {
        reject(
          new Error("Daemon connection closed before returning a result.")
        );
      }
    });
  });
}

async function handleDaemonLine(
  line: string,
  socket: net.Socket,
  server: net.Server,
  cwd: string
): Promise<void> {
  const request = parseDaemonRequest(line);
  if (!request) {
    send(socket, { type: "error", message: "Invalid daemon request." });
    return;
  }

  if (request.type === "status") {
    send(socket, { type: "status", status: getDaemonStatus(cwd) });
    return;
  }

  if (request.type === "stop") {
    send(socket, { type: "stopped", status: getDaemonStatus(cwd) });
    setTimeout(() => server.close(), 10);
    return;
  }

  try {
    const exitCode = await runLocalSession(
      request.config,
      {
        stdout: {
          write: (chunk: string | Uint8Array) => {
            send(socket, { type: "stdout", chunk: String(chunk) });
            return true;
          }
        },
        stderr: {
          write: (chunk: string | Uint8Array) => {
            send(socket, { type: "stderr", chunk: String(chunk) });
            return true;
          }
        }
      },
      { source: "daemon", startedBy: "daemon" }
    );
    send(socket, { type: "result", exitCode });
  } catch (error) {
    send(socket, { type: "error", message: String(error) });
  }
}

function send(socket: net.Socket, response: DaemonResponse): void {
  socket.write(`${JSON.stringify(response)}\n`);
}

function parseDaemonRequest(line: string): DaemonRequest | undefined {
  try {
    const parsed = JSON.parse(line) as Partial<DaemonRequest>;
    if (parsed.type === "status" || parsed.type === "stop") {
      return parsed as DaemonRequest;
    }
    if (
      parsed.type === "run" &&
      parsed.config &&
      Array.isArray(parsed.config.command)
    ) {
      return parsed as DaemonRequest;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function parseDaemonResponse(line: string): DaemonResponse | undefined {
  try {
    const parsed = JSON.parse(line) as Partial<DaemonResponse>;
    if (typeof parsed.type === "string") {
      return parsed as DaemonResponse;
    }
  } catch {
    return undefined;
  }
  return undefined;
}
