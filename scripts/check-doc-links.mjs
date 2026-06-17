#!/usr/bin/env node

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignoredDirs = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".turbo",
  ".release",
  ".onpath",
  "artifacts",
  "coverage",
  ".next",
  "out"
]);

async function exists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirs.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

function isExternalLink(target) {
  return /^(https?:|mailto:|tel:|data:)/i.test(target);
}

function stripTitle(target) {
  const trimmed = target.trim();
  const quoteIndex = trimmed.search(/\s["']/);
  return quoteIndex === -1 ? trimmed : trimmed.slice(0, quoteIndex);
}

const markdownFiles = (await walk(root)).filter((file) => file.endsWith(".md"));
const issues = [];
const linkPattern = /(!?)\[[^\]\n]+\]\(([^)\n]+)\)/g;

for (const file of markdownFiles) {
  const text = await readFile(file, "utf8");
  let match;

  while ((match = linkPattern.exec(text)) !== null) {
    const isImage = match[1] === "!";
    if (isImage) {
      continue;
    }

    const rawTarget = stripTitle(match[2]);
    if (!rawTarget || rawTarget.startsWith("#") || isExternalLink(rawTarget)) {
      continue;
    }

    const fileTarget = rawTarget.split("#")[0];
    if (!fileTarget) {
      continue;
    }

    const decodedTarget = decodeURIComponent(fileTarget);
    const resolved = path.resolve(path.dirname(file), decodedTarget);
    if (!(await exists(resolved))) {
      issues.push({
        file: path.relative(root, file),
        target: rawTarget
      });
    }
  }
}

if (issues.length > 0) {
  console.error("Broken local documentation links:");
  for (const issue of issues) {
    console.error(`- ${issue.file}: ${issue.target}`);
  }
  process.exit(1);
}

console.log(
  `Documentation links OK (${markdownFiles.length} Markdown files checked).`
);
