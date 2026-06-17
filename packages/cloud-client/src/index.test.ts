import { generateKeyPairSync, sign } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createEvent } from "@onpath/core";
import {
  type DetectorPackManifest,
  canonicalManifestPayload,
  verifyDetectorPackManifest
} from "@onpath/detector-pack";
import {
  buildSupportBundlePayload,
  buildSyncPayloadsFromEvents
} from "@onpath/sync-client";

import {
  buildDashboardIngestUpload,
  buildDashboardRetentionUpdate,
  buildDashboardSessionDelete,
  buildDashboardSupportBundleUpload,
  buildDashboardWorkspaceDataDelete,
  buildSupportBundleUpload,
  buildSyncSessionSummaryUpload,
  assertNoHostedCloudImplementationBundled,
  createCloudClient,
  createDisabledCloudClient,
  createMockCloudTransport,
  hashCloudToken,
  redactCloudSecrets,
  safeCloudResultJson
} from "./index.js";

const token = "ags_cloud_token_1234567890abcdef";
const origin = "https://api.onpath.test";

const findingEvent = createEvent({
  id: "evt_find_1",
  sessionId: "ses_1",
  occurredAt: "2026-06-05T00:00:00.000Z",
  type: "detector.finding",
  source: "detector",
  payload: {
    findingId: "find_1",
    detectorId: "repeated-failure-output",
    severity: "warning",
    confidence: 0.96,
    evidenceEventIds: ["evt_cmd_1", "evt_cmd_2"],
    title: "Repeated failure output detected",
    summary: "Expected status 401, received 200 in /Users/cristian/project",
    recoveryPrompt: "Inspect src/auth/session.test.ts and api_key=abc123456.",
    repeatedCommand: "pnpm test src/auth/session.test.ts",
    failureExcerpt: "Expected status 401, received 200",
    attempts: 4,
    commandHash: "cmd_hash",
    outputSignature: "out_sig"
  }
});

describe("cloud client boundary", () => {
  it("keeps disabled cloud clients offline and non-fatal", async () => {
    const result = await createDisabledCloudClient().getEntitlementStatus();

    expect(result.ok).toBe(false);
    expect(result.remoteContacted).toBe(false);
    if (result.ok) {
      throw new Error("Expected disabled client error");
    }
    expect(result.error.code).toBe("missing-token");
    expect(result.error.message).toContain(
      "Local monitoring remains available"
    );
  });

  it("does not send tokens to origins outside the allow-list", async () => {
    const transport = createMockCloudTransport({});
    const result = await createCloudClient({
      origin,
      token,
      allowedOrigins: ["https://different.onpath.test"],
      transport
    }).getEntitlementStatus();

    expect(result.ok).toBe(false);
    expect(result.remoteContacted).toBe(false);
    expect(transport.requests()).toHaveLength(0);
    if (result.ok) {
      throw new Error("Expected origin-not-allowed error");
    }
    expect(result.error.code).toBe("origin-not-allowed");
    expect(safeCloudResultJson(result)).not.toContain(token);
    expect(
      safeCloudResultJson({
        token: "onpath_dashboard_1234567890abcdef1234567890abcdef"
      })
    ).not.toContain("onpath_dashboard_1234567890abcdef1234567890abcdef");
  });

  it("uses local mocks for entitlement, detector pack, and pro metadata endpoints", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const manifest: DetectorPackManifest = {
      schemaVersion: 1,
      packId: "pack.team",
      displayName: "Team Pack",
      version: "1.0.0",
      minOnPathVersion: "0.0.0",
      detectors: [
        {
          id: "detector.team",
          displayName: "Team Detector",
          entrypoint: "./detectors/team.js",
          kind: "detector"
        }
      ]
    };
    manifest.signature = {
      algorithm: "ed25519",
      keyId: "test-key",
      signature: sign(
        null,
        Buffer.from(canonicalManifestPayload(manifest)),
        privateKey
      ).toString("base64")
    };
    const transport = createMockCloudTransport({
      "GET /v1/entitlements/status": {
        status: 200,
        body: {
          schemaVersion: 1,
          tokenHash: hashCloudToken(token),
          state: "active",
          plan: "team",
          features: ["detector-packs", "pro-engine", "sync"],
          checkedAt: "2026-06-05T00:00:00.000Z"
        }
      },
      "GET /v1/detector-packs": {
        status: 200,
        body: {
          schemaVersion: 1,
          packs: [
            {
              packId: "pack.team",
              displayName: "Team Pack",
              version: "1.0.0",
              minOnPathVersion: "0.0.0",
              signed: true
            }
          ]
        }
      },
      "GET /v1/detector-packs/pack.team/manifest": {
        status: 200,
        body: {
          schemaVersion: 1,
          manifest
        }
      },
      "GET /v1/pro-engine/metadata": {
        status: 200,
        body: {
          schemaVersion: 1,
          engine: {
            apiVersion: 1,
            engineId: "pro.semantic",
            version: "1.0.0",
            minOnPathVersion: "0.0.0",
            capabilities: ["semantic-loop-detector"]
          },
          downloadAvailable: true
        }
      }
    });
    const client = createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport
    });

    await expect(client.getEntitlementStatus()).resolves.toMatchObject({
      ok: true,
      data: { plan: "team" }
    });
    await expect(client.listDetectorPacks()).resolves.toMatchObject({
      ok: true,
      data: { packs: [{ packId: "pack.team" }] }
    });
    const manifestResult = await client.getDetectorPackManifest("pack.team");
    expect(manifestResult).toMatchObject({
      ok: true,
      data: { manifest: { packId: "pack.team" } }
    });
    if (!manifestResult.ok) {
      throw new Error("Expected detector pack manifest");
    }
    expect(
      verifyDetectorPackManifest({
        manifest: manifestResult.data.manifest,
        publicKeys: {
          "test-key": publicKey
            .export({ format: "pem", type: "spki" })
            .toString()
        },
        agentStallVersion: "0.0.0"
      }).valid
    ).toBe(true);
    await expect(client.getProEngineMetadata()).resolves.toMatchObject({
      ok: true,
      data: { engine: { engineId: "pro.semantic" } }
    });
    expect(
      transport.requests().every((request) => request.origin === origin)
    ).toBe(true);
  });

  it("maps entitlement, rate-limit, and service errors explicitly", async () => {
    const expired = createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport: createMockCloudTransport({
        "GET /v1/entitlements/status": { status: 401 }
      })
    });
    const limited = createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport: createMockCloudTransport({
        "GET /v1/detector-packs": {
          status: 429,
          headers: { "Retry-After": "3" }
        }
      })
    });
    const unavailable = createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport: createMockCloudTransport({
        "GET /v1/pro-engine/metadata": { status: 503 }
      })
    });

    await expect(expired.getEntitlementStatus()).resolves.toMatchObject({
      ok: false,
      error: { code: "expired-token" },
      remoteContacted: true
    });
    await expect(limited.listDetectorPacks()).resolves.toMatchObject({
      ok: false,
      error: { code: "rate-limited", retryAfterMs: 3000 },
      remoteContacted: true
    });
    await expect(unavailable.getProEngineMetadata()).resolves.toMatchObject({
      ok: false,
      error: { code: "service-unavailable" },
      remoteContacted: true
    });
  });

  it("uploads only redacted Phase 9 sync summaries through local mocks", async () => {
    const payloads = buildSyncPayloadsFromEvents([findingEvent]);
    const uploadBody = buildSyncSessionSummaryUpload(payloads);
    if (!uploadBody.ok) {
      throw new Error("Expected valid upload body");
    }

    const transport = createMockCloudTransport({
      "POST /v1/sync/session-summary": {
        status: 202,
        body: {
          schemaVersion: 1,
          uploadId: "upl_1",
          accepted: true,
          receivedPayloads: payloads.length
        }
      }
    });
    const result = await createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport
    }).uploadSessionSummary(payloads);
    const requestText = JSON.stringify(transport.requests()[0]?.body);

    expect(result).toMatchObject({
      ok: true,
      data: { accepted: true, receivedPayloads: payloads.length }
    });
    expect(requestText).not.toContain("Expected status 401");
    expect(requestText).not.toContain("/Users/cristian/project");
    expect(requestText).not.toContain("src/auth/session.test.ts");
    expect(requestText).not.toContain("api_key");
  });

  it("uploads dashboard ingest payloads through the dashboard API boundary", async () => {
    const payloads = buildSyncPayloadsFromEvents([findingEvent]);
    const uploadBody = buildDashboardIngestUpload({
      orgId: "org_test",
      workspaceId: "workspace_test",
      payloads
    });
    if (!uploadBody.ok) {
      throw new Error("Expected valid dashboard ingest body");
    }

    const transport = createMockCloudTransport({
      "POST /api/dashboard/ingest": {
        status: 202,
        body: {
          ok: true,
          endpoint: "POST /api/dashboard/ingest",
          schemaVersion: 1,
          data: {
            workspaceId: "workspace_test",
            acceptedPayloads: payloads.length,
            duplicatePayloads: 0,
            retainedPayloads: payloads.length,
            prunedPayloads: 0
          }
        }
      }
    });
    const result = await createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport
    }).uploadDashboardIngest({
      orgId: "org_test",
      workspaceId: "workspace_test",
      payloads
    });
    const request = transport.requests()[0];
    const requestText = JSON.stringify(request?.body);

    expect(result).toMatchObject({
      ok: true,
      endpoint: "POST /api/dashboard/ingest",
      data: { acceptedPayloads: payloads.length }
    });
    expect(request?.path).toBe("/api/dashboard/ingest");
    expect(requestText).toContain('"orgId":"org_test"');
    expect(requestText).toContain('"workspaceId":"workspace_test"');
    expect(requestText).not.toContain("Expected status 401");
    expect(requestText).not.toContain("src/auth/session.test.ts");
  });

  it("reads support-safe export and writes hosted lifecycle mutations through the dashboard API boundary", async () => {
    const now = "2026-06-05T00:00:00.000Z";
    const transport = createMockCloudTransport({
      "GET /api/dashboard/support-export?orgId=org_test&workspaceId=workspace_test":
        {
          status: 200,
          body: {
            ok: true,
            endpoint: "GET /api/dashboard/support-export",
            schemaVersion: 1,
            data: {
              generatedAt: now,
              orgIdHash: "org_hash",
              workspaceIdHash: "workspace_hash",
              viewerRole: "support",
              retentionDays: 30,
              sessionCount: 2,
              findingCount: 2,
              policyDecisionCount: 2,
              privacy: { rawIncluded: false },
              analytics: { schemaVersion: 1 },
              syncHealth: null,
              supportBundle: null,
              mutationAudit: []
            }
          }
        },
      "PATCH /api/dashboard/workspaces/workspace_test/retention?orgId=org_test":
        {
          status: 200,
          body: {
            ok: true,
            endpoint: "PATCH /api/dashboard/workspaces/:id/retention",
            schemaVersion: 1,
            data: {
              workspaceId: "workspace_test",
              retentionDays: 14,
              prunedPayloads: 0,
              updatedAt: now
            }
          }
        },
      "DELETE /api/dashboard/workspaces/workspace_test/data?orgId=org_test": {
        status: 200,
        body: {
          ok: true,
          endpoint: "DELETE /api/dashboard/workspaces/:id/data",
          schemaVersion: 1,
          data: {
            workspaceIdHash: "workspace_hash",
            deletedAt: now,
            deletedPayloads: 2,
            deletedSupportBundle: true,
            deletedTombstones: 1
          }
        }
      },
      "DELETE /api/dashboard/sessions/ses_test?orgId=org_test&workspaceId=workspace_test":
        {
          status: 200,
          body: {
            ok: true,
            endpoint: "DELETE /api/dashboard/sessions/:id",
            schemaVersion: 1,
            data: {
              workspaceId: "workspace_test",
              sessionIdHash: "session_hash",
              deletedAt: now
            }
          }
        }
    });
    const client = createCloudClient({
      origin,
      token,
      allowedOrigins: [origin],
      transport
    });

    const supportExport = await client.getDashboardSupportExport({
      orgId: "org_test",
      workspaceId: "workspace_test"
    });
    expect(supportExport).toMatchObject({
      ok: true,
      data: { viewerRole: "support", sessionCount: 2 }
    });
    await expect(
      client.updateDashboardRetention({
        orgId: "org_test",
        workspaceId: "workspace_test",
        retentionDays: 14,
        reason: "reduce noisy retained summaries",
        now
      })
    ).resolves.toMatchObject({
      ok: true,
      data: { retentionDays: 14 }
    });
    await expect(
      client.deleteDashboardWorkspaceData({
        orgId: "org_test",
        workspaceId: "workspace_test",
        reason: "owner requested hosted data reset",
        now
      })
    ).resolves.toMatchObject({
      ok: true,
      data: { deletedPayloads: 2, deletedSupportBundle: true }
    });
    await expect(
      client.deleteDashboardSession({
        orgId: "org_test",
        workspaceId: "workspace_test",
        sessionId: "ses_test",
        reason: "owner requested session removal",
        now
      })
    ).resolves.toMatchObject({
      ok: true,
      data: { sessionIdHash: "session_hash" }
    });

    expect(transport.requests().map((request) => request.method)).toEqual([
      "GET",
      "PATCH",
      "DELETE",
      "DELETE"
    ]);
    expect(transport.requests()[1]?.body).toMatchObject({
      retentionDays: 14,
      reason: "reduce noisy retained summaries",
      now
    });
    expect(safeCloudResultJson(supportExport)).not.toContain(token);
  });

  it("requires explicit support-bundle payloads for support uploads", () => {
    const supportBundle = buildSupportBundlePayload({
      sessionId: "ses_1",
      reason: "Support case without raw terminal upload",
      includedPayloadIds: ["syn_1"],
      now: "2026-06-05T00:00:00.000Z"
    });

    expect(buildSupportBundleUpload(supportBundle).ok).toBe(true);
    expect(buildSupportBundleUpload({ rawIncluded: true }).ok).toBe(false);
    expect(
      buildDashboardSupportBundleUpload({
        orgId: "org_test",
        workspaceId: "workspace_test",
        supportBundle: { commandText: "npm test" }
      }).ok
    ).toBe(false);
    expect(
      buildDashboardRetentionUpdate({
        orgId: "org_test",
        workspaceId: "workspace_test",
        retentionDays: 0
      }).ok
    ).toBe(false);
    expect(
      buildDashboardWorkspaceDataDelete({
        orgId: "",
        workspaceId: "workspace_test"
      }).ok
    ).toBe(false);
    expect(
      buildDashboardSessionDelete({
        orgId: "org_test",
        workspaceId: "workspace_test",
        sessionId: ""
      }).ok
    ).toBe(false);
  });

  it("redacts raw cloud and license-shaped tokens from safe output", () => {
    expect(redactCloudSecrets(`token ${token}`)).not.toContain(token);
    expect(redactCloudSecrets(`token ${token}`)).toContain(
      "[REDACTED_CLOUD_TOKEN]"
    );
  });

  it("detects hosted cloud implementation paths in package file lists", () => {
    expect(
      assertNoHostedCloudImplementationBundled([
        "packages/cloud-client/src/index.ts"
      ])
    ).toBe(true);
    expect(
      assertNoHostedCloudImplementationBundled([
        "packages/cloud-service/src/server.ts"
      ])
    ).toBe(false);
  });
});
