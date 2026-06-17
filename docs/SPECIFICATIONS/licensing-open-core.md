# Licensing and Open-Core Specification

## Public License

Recommended public license: Apache-2.0.

Rationale:

- Developer-friendly.
- Permissive enough for broad adoption.
- Compatible with commercial distribution strategy.

The Apache-2.0 license text is present in [LICENSE](../../LICENSE).

## Token Reality

The official public CLI can require an access token. Since the public repo is open source, a fork can remove the token check.

Therefore, token checks must not be treated as the core moat.

## Token-Gated Value

Use tokens to gate:

- Official binary usage.
- Signed detector pack updates.
- Cloud API.
- Pro engine download.
- Team dashboard.
- Private rules.
- Paid adapters and features.
- Official support.

Phase 6 follow-up streams classify tokens as distribution and entitlement signals only. They must not be required for public source-build monitoring, deterministic detectors, local reports, or the Phase 3 demo.

## Public Source Behavior

Source builds should support local development and tests without contacting a license service.

Official binary behavior can differ, but must be explicit:

- First-run token prompt.
- Clear offline behavior.
- Clear entitlement failure message.
- No hidden upload of local session data.

Implemented public source behavior:

- `onpath license login --token <token>` stores a local token file.
- `onpath license status` reports local token state without contacting an entitlement service.
- `onpath cloud status` reports disabled/offline cloud readiness without contacting an entitlement service.
- Missing tokens do not block local monitoring, tests, reports, or the Phase 3 demo.
- Status output includes a token hash, never the raw token.

Default token path:

```text
$ONPATH_TOKEN_FILE
$XDG_CONFIG_HOME/onpath/license.json
~/.config/onpath/license.json
```

Token format currently accepted by the public client:

```text
ags_<opaque-token>
```

The public token client is a boundary for official distribution features, not a security moat for source builds.

## Signed Detector Pack Boundary

The public detector pack manifest is implemented in `packages/detector-pack`.

Manifest shape:

```ts
type DetectorPackManifest = {
  schemaVersion: 1;
  packId: string;
  displayName: string;
  version: string;
  minOnPathVersion: string;
  expiresAt?: string;
  detectors: Array<{
    id: string;
    displayName: string;
    entrypoint: string;
    kind: "detector";
  }>;
  signature?: {
    algorithm: "ed25519";
    keyId: string;
    signature: string;
  };
};
```

Verification fails closed for:

- invalid manifest shape
- unsigned packs
- unknown signing keys
- invalid signatures
- expired packs
- incompatible OnPath versions

Public deterministic detectors continue to work without detector packs.

## Pro Loader Boundary

The public repo can define:

- Pro engine interface.
- Detector pack interface.
- Signature verification.
- Entitlement check.

The public repo should not include:

- Private semantic detector implementation.
- Private rules.
- Cloud dashboard logic.
- Organization analytics.

The public pro loader interface is implemented in `packages/pro-loader`. Missing or incompatible pro engines produce status results and do not break public deterministic detectors.

Public release verification checks that package file lists do not include private implementation paths such as `private`, `pro-engine-private`, `semantic-engine`, or `cloud-dashboard`.

## Cloud Client Boundary

The public Cloud API client boundary is implemented in `packages/cloud-client`.

It includes:

- endpoint type definitions for entitlements, detector packs, pro engine metadata, sync summaries, and support bundles
- disabled/offline source-build behavior
- local mock transports for tests
- allow-listed HTTPS origin checks before tokens are sent
- upload validation for redacted sync summaries and explicit support bundles

It does not include hosted API implementation code. Public release verification rejects hosted paths such as `cloud-service`, `hosted-api`, and `entitlement-service`.

## Privacy and Trust

Users should be able to inspect what is stored locally and what is sent remotely. Default behavior should be local-only.

Future hosted cloud upload, analytics, and support features must provide previewable upload behavior and clear offline handling before implementation. The public Phase 9 sync boundary already provides local redacted previews and queue mocks without real upload.
