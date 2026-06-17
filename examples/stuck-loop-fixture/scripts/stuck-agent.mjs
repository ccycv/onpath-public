#!/usr/bin/env node

import { spawnSync } from "node:child_process";

const attempts = 4;
const commandLabel = "node test/auth-status.test.mjs";
let lastStatus = 1;

for (let attempt = 0; attempt < attempts; attempt += 1) {
  console.log(`ONPATH_COMMAND_START ${commandLabel}`);

  const result = spawnSync(process.execPath, ["test/auth-status.test.mjs"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      FORCE_COLOR: "0",
      NO_COLOR: "1"
    }
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }

  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  lastStatus = typeof result.status === "number" ? result.status : 1;
  console.log(`ONPATH_COMMAND_END exit=${lastStatus}`);
}

process.exit(lastStatus);
