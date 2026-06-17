# Phase 11: Cloud API

## Goal

Provide the service boundary for paid detector packs, pro engine access, sync, dashboard, analytics, and support features.

Status: complete for public Cloud API client boundary.

The Cloud API is a paid or official distribution surface. It must not become required for public local monitoring.

## Product Boundary

Public source may include:

- Cloud client interfaces.
- Endpoint type definitions.
- Local mock server fixtures.
- Explicit offline behavior.

Implemented in public source:

- `packages/cloud-client` defines typed endpoint contracts, response schemas, error codes, and result envelopes.
- `createCloudClient` uses an injected transport and allow-listed HTTPS origins so tests can exercise API behavior without live service access.
- `createDisabledCloudClient` reports explicit offline/missing-token behavior for source builds.
- `createMockCloudTransport` provides local endpoint fixtures for client tests.
- `onpath cloud status` reports local token/cloud readiness without contacting a remote service.
- Release verification rejects hosted cloud implementation paths such as `cloud-service`, `hosted-api`, and `entitlement-service`.

Private or paid surfaces may include:

- Hosted API implementation.
- Entitlement service.
- Detector pack and pro engine distribution.
- Dashboard and support backends.

## Scope

Completed:

- Define API authentication and entitlement model.
- Define endpoints for detector packs, pro engine metadata, sync, and support status.
- Define rate limits and error handling.
- Add local mock client tests.
- Keep public clients testable without live service access.

Excluded:

- Requiring cloud API for `onpath run`.
- Uploading local event data by default.
- Treating token checks as an open-source security moat.
- Shipping hosted service implementation in public packages.

## Endpoint Families

Initial endpoint families:

- `GET /v1/entitlements/status`
- `GET /v1/detector-packs`
- `GET /v1/detector-packs/{id}/manifest`
- `GET /v1/pro-engine/metadata`
- `POST /v1/sync/session-summary`
- `POST /v1/support/bundle`

Endpoint names are planning targets. Implementation may adjust them through an API specification review.

## Testing Plan

Completed:

- Cloud client mock tests.
- Offline and entitlement error tests.
- Rate-limit handling tests.
- Payload redaction tests for upload endpoints.
- Release verification proving hosted implementation code is not bundled.

## Acceptance

- Public client tests use local mocks or fixtures.
- Offline behavior remains clear through disabled clients and `onpath cloud status`.
- Cloud API does not become required for local monitoring.
- Entitlement errors are explicit and actionable.
- Token handling does not print raw tokens.

## Risks

- Cloud dependencies creeping into local workflows.
- Entitlement failures becoming confusing or blocking.
- API payloads collecting more content than necessary.

## Handoff

Phase 12 can start after the IDE extension read-only boundary is approved. Future hosted API work must preserve the public client schemas, allow-listed-origin token behavior, mock-test contract, and local-monitoring independence.
