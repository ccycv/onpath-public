# ADR 0001: Open-Core, Local-First Public POC

Status: accepted

Date: 2026-06-04

## Context

OnPath needs adoption from developers who already use local coding agents. The POC must be useful without a cloud service and should not depend on paid features to prove the main loop-detection value.

The project also has an intended commercial path. Because the public repo is open source, any public token check can be removed by a fork.

## Decision

Build the public POC as local-first open core.

The public product includes local CLI, daemon, schema, basic detectors, terminal wrapper, file watcher, adapters, MCP server, reports, and docs.

Commercial value is protected through official distribution, signed detector packs, private pro engine, cloud services, team dashboard, private rules, paid adapters, and support.

## Consequences

- The public repo remains useful and developer-friendly.
- Token checks must not be described as preventing all source forks.
- Paid capabilities must live outside code that is trivially removed from the public repo.
- Local privacy becomes a core product promise.

## Follow-Ups

- Confirm Apache-2.0 license.
- Define official binary token behavior.
- Define signed detector pack format.
