#!/usr/bin/env node

import process from "node:process";

import { serveDaemon } from "./index.js";

const cwdArgIndex = process.argv.indexOf("--cwd");
const cwd =
  cwdArgIndex >= 0 && process.argv[cwdArgIndex + 1]
    ? process.argv[cwdArgIndex + 1]
    : process.cwd();

try {
  await serveDaemon({ cwd: pathString(cwd) });
} catch (error) {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 2;
}

function pathString(value: string | undefined): string {
  return value ?? process.cwd();
}
