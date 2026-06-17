#!/usr/bin/env node

import { realpathSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { runOnPathMcpStdioServer } from "./index.js";

export type McpStdioCliOptions = {
  databasePath?: string;
  workspaceRoots: string[];
};

export function resolveMcpStdioCliOptions(
  argv: string[],
  cwd = process.cwd()
): McpStdioCliOptions {
  const dbIndex = argv.indexOf("--db");
  const dbValue = dbIndex >= 0 ? argv[dbIndex + 1] : undefined;
  const workspaceRoots = valuesForFlag(argv, "--workspace").map((value) =>
    path.resolve(cwd, value)
  );
  const help = argv.includes("--help") || argv.includes("-h");
  if (help) {
    throw new Error(
      [
        "Usage: onpath-mcp [--db <events.sqlite>] [--workspace <project-or-parent>...]",
        "",
        "Starts the local read-only OnPath MCP stdio server.",
        "Default workspace: <cwd>",
        "Default database discovery: <workspace>/.onpath/events.sqlite and child projects"
      ].join("\n")
    );
  }
  if (dbIndex >= 0 && !dbValue) {
    throw new Error("Missing value for --db.");
  }

  const databasePath = dbValue
    ? path.isAbsolute(dbValue)
      ? dbValue
      : path.join(cwd, dbValue)
    : path.join(cwd, ".onpath", "events.sqlite");

  return {
    databasePath: dbValue ? path.resolve(databasePath) : undefined,
    workspaceRoots: workspaceRoots.length > 0 ? workspaceRoots : [cwd]
  };
}

function valuesForFlag(argv: string[], flag: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== flag) {
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${flag}.`);
    }
    values.push(value);
    index += 1;
  }
  return values;
}

async function main(): Promise<void> {
  const options = resolveMcpStdioCliOptions(process.argv.slice(2));
  await runOnPathMcpStdioServer(options);
}

function isCliEntrypoint(): boolean {
  if (!process.argv[1]) {
    return false;
  }

  try {
    return (
      realpathSync(fileURLToPath(import.meta.url)) ===
      realpathSync(process.argv[1])
    );
  } catch {
    return false;
  }
}

if (isCliEntrypoint()) {
  main().catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 2;
  });
}
