# ADR 0002: TypeScript, Node.js, and pnpm Workspace

Status: accepted

Date: 2026-06-04

## Context

The product needs a CLI, local daemon, event schema, SQLite store, PTY wrapper, file watcher, detectors, and eventually MCP server. The pasted brief recommends TypeScript, Node.js, pnpm, SQLite, Zod, node-pty, Fastify, and Vitest.

Official Node.js release information shows Node 24 as Active LTS on the research date. Node 22 remains Maintenance LTS, while Node 20 is EOL.

## Decision

Use TypeScript for the public POC.

Use Node.js 24 LTS as the recommended runtime. Keep Node 22 compatibility as an early implementation consideration only if native dependency testing requires it.

Use pnpm workspaces for the monorepo. Add Turborepo once there are enough package scripts to benefit from caching and task orchestration.

## Consequences

- Zod can define runtime schemas and infer TypeScript types.
- pnpm `workspace:` dependencies can prevent accidental registry resolution.
- Native dependencies must be tested early on the supported platforms.
- The repo can scale from a small POC to multiple packages without a later migration.

## Follow-Ups

- Add `pnpm-workspace.yaml`.
- Add strict TypeScript config.
- Verify `node-pty` and `better-sqlite3` on Node 24.
- Add CI matrix after first code scaffold.
