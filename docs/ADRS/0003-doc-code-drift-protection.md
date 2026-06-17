# ADR 0003: Documentation and Code Drift Protection

Status: accepted

Date: 2026-06-04

## Context

The project is currently docs-first. As implementation begins, event contracts, detector behavior, adapter behavior, and licensing promises can drift quickly.

## Decision

Add repository-local documentation checks:

- A tracker that links all development documents.
- A link checker for local Markdown links.
- A drift map from code areas to documents.
- A drift baseline that records reviewed source and document hashes.

## Consequences

- CI can fail when mapped code or docs change without a reviewed baseline update.
- The project can start with planned watch paths before source code exists.
- Contributors must learn the difference between updating docs and refreshing the drift baseline.

## Follow-Ups

- Add CI once git and package manager setup exist.
- Expand the drift map as packages are added.
- Consider adding generated API docs later for public TypeScript interfaces.
