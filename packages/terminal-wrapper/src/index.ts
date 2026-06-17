import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";

import {
  type OnPathEvent,
  createEvent,
  createOutputSignature,
  hashString,
  normalizeCommand,
  redactSecrets
} from "@onpath/core";

export type TerminalStream = "stdout" | "stderr" | "combined";

export type TerminalRunOptions = {
  sessionId: string;
  command: string[];
  cwd: string;
  usePty?: boolean;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onControl?: (control: TerminalProcessControl) => void;
  onEvent: (event: OnPathEvent) => void | Promise<void>;
  onOutput?: (stream: TerminalStream, chunk: string) => void;
};

export type TerminalProcessControl = {
  terminate: (signal?: NodeJS.Signals) => void;
  pause: () => void;
  resume: () => void;
};

export type TerminalRunResult = {
  exitCode: number | null;
  elapsedMs: number;
  usedPty: boolean;
};

type ActiveCommand = {
  commandText: string;
  normalizedCommand: string;
  commandHash: string;
  startedAt: number;
  output: string[];
};

type PtyProcess = {
  onData: (listener: (data: string) => void) => void;
  onExit: (listener: (event: { exitCode: number }) => void) => void;
  kill?: (signal?: string) => void;
};

type PtyModule = {
  spawn: (
    command: string,
    args: string[],
    options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
    }
  ) => PtyProcess;
};

const commandStartPattern = /^ONPATH_COMMAND_START\s+(.+)$/;
const commandEndPattern = /^ONPATH_COMMAND_END(?:\s+exit=(\d+))?/;
const require = createRequire(import.meta.url);

export async function runTerminalCommand(
  options: TerminalRunOptions
): Promise<TerminalRunResult> {
  if (
    options.usePty !== false &&
    process.env.ONPATH_DISABLE_PTY !== "1" &&
    options.env?.ONPATH_DISABLE_PTY !== "1"
  ) {
    const ptyResult = await tryRunWithPty(options);
    if (ptyResult) {
      return ptyResult;
    }
  }
  return runDirectCommand(options);
}

async function tryRunWithPty(
  options: TerminalRunOptions
): Promise<TerminalRunResult | undefined> {
  try {
    const nodePty = require("node-pty") as unknown as PtyModule;
    return await runPtyCommand(options, nodePty);
  } catch {
    return undefined;
  }
}

async function runPtyCommand(
  options: TerminalRunOptions,
  nodePty: PtyModule
): Promise<TerminalRunResult> {
  const startedAt = Date.now();
  const [command, ...args] = options.command;
  if (!command) {
    throw new Error("Terminal command cannot be empty.");
  }

  return await new Promise<TerminalRunResult>((resolve) => {
    const child = nodePty.spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env }
    });
    const tracker = createAttemptTracker(options);
    options.onControl?.({
      terminate: (signal = "SIGTERM") => child.kill?.(signal),
      pause: () => child.kill?.("SIGSTOP"),
      resume: () => child.kill?.("SIGCONT")
    });
    const cleanupAbort = watchAbort(options.signal, () => {
      child.kill?.("SIGTERM");
    });

    child.onData((data) => {
      options.onOutput?.("combined", data);
      void tracker.observe("combined", data);
    });

    child.onExit(({ exitCode }) => {
      cleanupAbort();
      void tracker.close(exitCode).then(() => {
        resolve({
          exitCode,
          elapsedMs: Date.now() - startedAt,
          usedPty: true
        });
      });
    });
  });
}

async function runDirectCommand(
  options: TerminalRunOptions
): Promise<TerminalRunResult> {
  const startedAt = Date.now();
  const [command, ...args] = options.command;
  if (!command) {
    throw new Error("Terminal command cannot be empty.");
  }

  return await new Promise<TerminalRunResult>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      shell: false
    });
    const tracker = createAttemptTracker(options);
    options.onControl?.({
      terminate: (signal = "SIGTERM") => child.kill(signal),
      pause: () => signalChild(child.pid, "SIGSTOP"),
      resume: () => signalChild(child.pid, "SIGCONT")
    });
    const cleanupAbort = watchAbort(options.signal, () => {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGKILL");
        }
      }, 250).unref?.();
    });

    child.stdout?.on("data", (data: Buffer) => {
      const text = data.toString("utf8");
      options.onOutput?.("stdout", text);
      void tracker.observe("stdout", text);
    });

    child.stderr?.on("data", (data: Buffer) => {
      const text = data.toString("utf8");
      options.onOutput?.("stderr", text);
      void tracker.observe("stderr", text);
    });

    child.on("error", (error) => {
      cleanupAbort();
      reject(error);
    });
    child.on("close", (exitCode) => {
      cleanupAbort();
      void tracker.close(exitCode).then(() => {
        resolve({
          exitCode,
          elapsedMs: Date.now() - startedAt,
          usedPty: false
        });
      });
    });
  });
}

function signalChild(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(pid, signal);
  } catch {
    // The child may have exited between detection and intervention.
  }
}

function watchAbort(
  signal: AbortSignal | undefined,
  onAbort: () => void
): () => void {
  if (!signal) {
    return () => undefined;
  }

  if (signal.aborted) {
    onAbort();
    return () => undefined;
  }

  const listener = () => {
    onAbort();
  };
  signal.addEventListener("abort", listener, { once: true });
  return () => {
    signal.removeEventListener("abort", listener);
  };
}

function createAttemptTracker(options: TerminalRunOptions): {
  observe: (stream: TerminalStream, chunk: string) => Promise<void>;
  close: (exitCode: number | null) => Promise<void>;
} {
  let active = startCommandAttempt(options.command.join(" "));
  let sawExplicitMarker = false;
  let pendingLine = "";

  void emitStarted(active);

  async function observe(stream: TerminalStream, chunk: string): Promise<void> {
    const redacted = redactSecrets(chunk);
    const signature = createOutputSignature(redacted);
    await options.onEvent(
      createEvent({
        sessionId: options.sessionId,
        type: "terminal.output",
        source: "terminal",
        payload: {
          stream,
          text: redacted,
          redacted: true,
          outputSignature: signature.signature,
          excerpt: signature.excerpt
        }
      })
    );

    const lines = `${pendingLine}${redacted}`.split(/\r?\n/);
    pendingLine = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      const startMatch = commandStartPattern.exec(line);
      if (startMatch?.[1]) {
        if (!sawExplicitMarker && active.output.length > 0) {
          active.output = [];
        }
        sawExplicitMarker = true;
        active = startCommandAttempt(startMatch[1]);
        await emitStarted(active);
        continue;
      }

      const endMatch = commandEndPattern.exec(line);
      if (endMatch) {
        const exitCode = endMatch[1]
          ? Number.parseInt(endMatch[1], 10)
          : undefined;
        await emitEnded(active, exitCode);
        active = startCommandAttempt(options.command.join(" "));
        continue;
      }

      active.output.push(`${rawLine}\n`);
    }
  }

  async function close(exitCode: number | null): Promise<void> {
    if (pendingLine) {
      active.output.push(pendingLine);
      pendingLine = "";
    }
    await emitEnded(active, exitCode ?? undefined);
  }

  async function emitStarted(command: ActiveCommand): Promise<void> {
    await options.onEvent(
      createEvent({
        sessionId: options.sessionId,
        type: "command.started",
        source: "terminal",
        payload: {
          commandText: command.commandText,
          normalizedCommand: command.normalizedCommand,
          commandHash: command.commandHash,
          cwd: options.cwd
        }
      })
    );
  }

  async function emitEnded(
    command: ActiveCommand,
    exitCode: number | undefined
  ): Promise<void> {
    const output = command.output.join("");
    const signature = createOutputSignature(output);
    await options.onEvent(
      createEvent({
        sessionId: options.sessionId,
        type: "command.ended",
        source: "terminal",
        payload: {
          commandHash: command.commandHash,
          exitCode,
          durationMs: Date.now() - command.startedAt,
          outputSignature: signature.signature,
          failureExcerpt: signature.excerpt
        }
      })
    );
  }

  return {
    observe,
    close
  };
}

function startCommandAttempt(commandText: string): ActiveCommand {
  const normalizedCommand = normalizeCommand(commandText);
  return {
    commandText,
    normalizedCommand,
    commandHash: hashString(normalizedCommand),
    startedAt: Date.now(),
    output: []
  };
}
