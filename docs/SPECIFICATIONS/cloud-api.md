# Cloud API Specification

## Scope

The Cloud API is a paid/service boundary for entitlements, detector pack delivery, pro engine metadata, optional sync, dashboard, analytics, and support.

Public source includes `@onpath/cloud-client`, a typed client boundary with
local mocks, disabled/offline status helpers, and explicit HTTPS upload/read
requests for configured allow-listed origins. It does not include a hosted API
implementation and must not require the live service for local monitoring.

## Authentication

The public token client stores local token state. Cloud clients send tokens only to explicitly allow-listed HTTPS origins and must never print raw tokens.

Entitlement failures should be explicit:

- missing token
- expired token
- unsupported plan
- offline
- rate limited
- service unavailable

## Endpoint Families

Implemented client endpoint families:

| Endpoint                                         | Purpose                                                            | Requires Upload            |
| ------------------------------------------------ | ------------------------------------------------------------------ | -------------------------- |
| `GET /v1/entitlements/status`                    | Check token status and plan                                        | No local session upload    |
| `GET /v1/detector-packs`                         | List available signed packs                                        | No                         |
| `GET /v1/detector-packs/{id}/manifest`           | Fetch signed manifest                                              | No                         |
| `GET /v1/pro-engine/metadata`                    | Fetch pro engine version metadata                                  | No                         |
| `POST /v1/sync/session-summary`                  | Upload selected summaries                                          | Yes, opt-in                |
| `POST /v1/support/bundle`                        | Upload explicit support bundle                                     | Yes, explicit confirmation |
| `POST /api/dashboard/ingest`                     | Upload selected redacted payloads into a dashboard workspace       | Yes, opt-in                |
| `GET /api/dashboard/support-export`              | Read support-safe hosted dashboard export                          | No raw local data          |
| `POST /api/dashboard/support-bundles`            | Upload redacted support bundle metadata into a dashboard workspace | Yes, explicit confirmation |
| `PATCH /api/dashboard/workspaces/{id}/retention` | Update hosted retention for a workspace                            | No local data upload       |
| `DELETE /api/dashboard/workspaces/{id}/data`     | Delete hosted dashboard data for a workspace                       | No local data upload       |
| `DELETE /api/dashboard/sessions/{id}`            | Delete one hosted dashboard session record                         | No local data upload       |

## Error Handling

Cloud errors must not disable public deterministic monitoring. Source builds use mocks or disabled clients by default.

Implemented public errors:

- `missing-token`
- `expired-token`
- `unsupported-plan`
- `offline`
- `rate-limited`
- `service-unavailable`
- `origin-not-allowed`
- `invalid-request`
- `invalid-response`

`onpath cloud status` reports disabled/offline cloud status without contacting a
service. Explicit upload/read commands can contact only configured allow-listed
HTTPS origins with a token.

## Upload Rules

`POST /v1/sync/session-summary` accepts only Phase 9 redacted sync payloads. Raw command text, raw paths, terminal excerpts, and un-hashed summaries remain excluded.

`POST /api/dashboard/ingest` accepts the same redacted sync payloads plus explicit org/workspace metadata and returns the dashboard API result envelope. The CLI `sync upload` path uses this endpoint so uploaded payloads can become visible to API-mode dashboard views.

`POST /v1/support/bundle` accepts only explicit `support-bundle` payloads with
support consent.

`POST /api/dashboard/support-bundles` accepts strict-redacted support bundle metadata for a connected dashboard workspace. Browser/dashboard support bundle visibility still depends on the selected hosted deployment boundary.

`GET /api/dashboard/support-export` returns a support-safe dashboard export
with hash-only org/workspace identifiers, aggregate counts, privacy/retention
metadata, analytics, sync health, support metadata, and hash-only mutation
audit entries. It must not include raw local paths, command text, terminal
output, tokens, private repository URLs, or raw mutation reasons.

`PATCH /api/dashboard/workspaces/{id}/retention`,
`DELETE /api/dashboard/workspaces/{id}/data`, and
`DELETE /api/dashboard/sessions/{id}` mutate only hosted dashboard records.
They do not delete local `.onpath` data, local SQLite files, local reports, or
local AI-tool configuration. Owner/admin role authorization is enforced by the
dashboard runtime, and mutation audit rows store hashed detail/target values
only.

Hosted dashboard implementation code and production database configuration are
private. The public source repository exposes only typed client contracts,
schema validation, local mocks, disabled/offline behavior, and redacted payload
helpers. The public `@onpath/cloud-client` exposes typed helper methods for
dashboard ingest, support-bundle upload, support-safe export, retention update,
workspace data deletion, and session deletion so website/dashboard integrations
do not hardcode route paths. A production deployment still needs managed token
provisioning/rotation and hosting around the Node API process; the public source
does not bundle that managed service.

## Release Boundary

Public release verification rejects hosted implementation paths such as `cloud-service`, `hosted-api`, `entitlement-service`, and `cloud-dashboard`.

## Testing Requirements

- Mock client tests.
- Offline tests.
- Entitlement error tests.
- Rate limit tests.
- Upload redaction tests.
- Release boundary tests proving hosted implementation paths are excluded.
