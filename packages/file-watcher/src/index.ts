import { readFile } from "node:fs/promises";
import path from "node:path";

import chokidar, { type FSWatcher } from "chokidar";

import {
  type OnPathEvent,
  createEvent,
  hashString,
  redactPath
} from "@onpath/core";

export const defaultIgnoredDirectories = [
  ".git",
  "node_modules",
  "dist",
  "build",
  ".turbo",
  ".onpath",
  "coverage",
  ".next",
  "out"
] as const;

export type FileWatcherOptions = {
  sessionId: string;
  cwd: string;
  redactPaths?: boolean;
  onEvent: (event: OnPathEvent) => void | Promise<void>;
};

export type OnPathFileWatcher = {
  close: () => Promise<void>;
};

export async function startFileWatcher(
  options: FileWatcherOptions
): Promise<OnPathFileWatcher> {
  const pendingEvents = new Set<Promise<void>>();
  const watcher = chokidar.watch(options.cwd, {
    awaitWriteFinish: {
      pollInterval: 25,
      stabilityThreshold: 100
    },
    ignoreInitial: true,
    ignored: (candidatePath) => isIgnored(candidatePath, options.cwd)
  });

  const emitChange = async (
    changeType: "add" | "change" | "unlink",
    filePath: string
  ) => {
    const relativePath = path.relative(options.cwd, filePath);
    const displayPath = options.redactPaths ? undefined : relativePath;
    const contentHash =
      changeType === "unlink" ? undefined : await readContentHash(filePath);
    await options.onEvent(
      createEvent({
        sessionId: options.sessionId,
        type: "file.changed",
        source: "watcher",
        payload: {
          filePathHash: redactPath(path.resolve(filePath)),
          changeType,
          contentHash,
          displayPath
        }
      })
    );
  };

  const scheduleChange = (
    changeType: "add" | "change" | "unlink",
    filePath: string
  ) => {
    const pending = emitChange(changeType, filePath).catch(() => undefined);
    pendingEvents.add(pending);
    void pending.finally(() => pendingEvents.delete(pending));
  };

  watcher.on("add", (filePath) => {
    scheduleChange("add", filePath);
  });
  watcher.on("change", (filePath) => {
    scheduleChange("change", filePath);
  });
  watcher.on("unlink", (filePath) => {
    scheduleChange("unlink", filePath);
  });

  await ready(watcher);
  return {
    close: async () => {
      await watcher.close();
      while (pendingEvents.size > 0) {
        await Promise.allSettled([...pendingEvents]);
      }
    }
  };
}

export function isIgnored(candidatePath: string, cwd: string): boolean {
  const relative = path.relative(cwd, candidatePath);
  const segments = relative.split(path.sep);
  return segments.some((segment) =>
    defaultIgnoredDirectories.includes(
      segment as (typeof defaultIgnoredDirectories)[number]
    )
  );
}

async function readContentHash(filePath: string): Promise<string | undefined> {
  try {
    return hashString(await readFile(filePath, "utf8"));
  } catch {
    return undefined;
  }
}

async function ready(watcher: FSWatcher): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    watcher.once("ready", resolve);
    watcher.once("error", reject);
  });
}
