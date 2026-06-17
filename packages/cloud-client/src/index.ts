import { z } from "zod";

import { hashString, redactSecrets } from "@onpath/core";
import { type DetectorPackManifest } from "@onpath/detector-pack";
import {
  type SupportBundlePayload,
  type SyncPayload,
  assertNoRawSensitiveSyncFields,
  supportBundlePayloadSchema,
  validateSyncPayloads
} from "@onpath/sync-client";

export const CLOUD_API_VERSION = 1;
export const CLOUD_API_TOKEN_REDACTION = "[REDACTED_CLOUD_TOKEN]";

export const cloudEndpointSchema = z.enum([
  "GET /v1/entitlements/status",
  "GET /v1/detector-packs",
  "GET /v1/detector-packs/{id}/manifest",
  "GET /v1/pro-engine/metadata",
  "POST /v1/sync/session-summary",
  "POST /v1/support/bundle",
  "POST /api/dashboard/ingest",
  "GET /api/dashboard/support-export",
  "POST /api/dashboard/support-bundles",
  "PATCH /api/dashboard/workspaces/{id}/retention",
  "DELETE /api/dashboard/workspaces/{id}/data",
  "DELETE /api/dashboard/sessions/{id}"
]);

export const cloudErrorCodeSchema = z.enum([
  "missing-token",
  "expired-token",
  "unsupported-plan",
  "offline",
  "rate-limited",
  "service-unavailable",
  "origin-not-allowed",
  "invalid-request",
  "invalid-response"
]);

export const entitlementStatusSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    tokenHash: z.string().min(1),
    state: z.enum(["active", "expired", "unsupported-plan"]),
    plan: z.enum(["free", "pro", "team", "enterprise"]),
    features: z.array(z.string().min(1)),
    checkedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Expected an ISO-compatible date string"
    })
  })
  .strict();

export const detectorPackSummarySchema = z
  .object({
    packId: z.string().min(1),
    displayName: z.string().min(1),
    version: z.string().min(1),
    minOnPathVersion: z.string().min(1),
    signed: z.boolean()
  })
  .strict();

export const detectorPackListSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    packs: z.array(detectorPackSummarySchema)
  })
  .strict();

export const detectorPackManifestResponseSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    manifest: z.unknown()
  })
  .strict();

export const proEngineMetadataSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    engine: z
      .object({
        apiVersion: z.literal(1),
        engineId: z.string().min(1),
        version: z.string().min(1),
        minOnPathVersion: z.string().min(1),
        capabilities: z.array(z.string().min(1))
      })
      .strict(),
    downloadAvailable: z.boolean()
  })
  .strict();

export const syncSessionSummaryUploadSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    payloads: z.array(z.unknown()).min(1)
  })
  .strict();

export const supportBundleUploadSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    payload: z.unknown()
  })
  .strict();

export const uploadAcceptedSchema = z
  .object({
    schemaVersion: z.literal(CLOUD_API_VERSION),
    uploadId: z.string().min(1),
    accepted: z.literal(true),
    receivedPayloads: z.number().int().nonnegative()
  })
  .strict();

export const dashboardIngestAcceptedSchema = z
  .object({
    workspaceId: z.string().min(1),
    acceptedPayloads: z.number().int().nonnegative(),
    duplicatePayloads: z.number().int().nonnegative(),
    retainedPayloads: z.number().int().nonnegative(),
    prunedPayloads: z.number().int().nonnegative()
  })
  .strict();

export const dashboardSupportBundleAcceptedSchema = z
  .object({
    accepted: z.literal(true),
    workspaceId: z.string().min(1)
  })
  .strict();

export const dashboardSupportSafeExportSchema = z
  .object({
    generatedAt: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "Expected an ISO-compatible date string"
      }),
    orgIdHash: z.string().min(1),
    workspaceIdHash: z.string().min(1),
    viewerRole: z.enum(["owner", "admin", "member", "viewer", "support"]),
    retentionDays: z.number().int().positive(),
    sessionCount: z.number().int().nonnegative(),
    findingCount: z.number().int().nonnegative(),
    policyDecisionCount: z.number().int().nonnegative(),
    privacy: z.unknown(),
    analytics: z.unknown(),
    syncHealth: z.unknown().nullable(),
    supportBundle: z.unknown().nullable(),
    mutationAudit: z.array(z.unknown())
  })
  .strict();

export const dashboardRetentionUpdateAcceptedSchema = z
  .object({
    workspaceId: z.string().min(1),
    retentionDays: z.number().int().positive(),
    prunedPayloads: z.number().int().nonnegative(),
    updatedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Expected an ISO-compatible date string"
    })
  })
  .strict();

export const dashboardWorkspaceDataDeleteAcceptedSchema = z
  .object({
    workspaceIdHash: z.string().min(1),
    deletedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Expected an ISO-compatible date string"
    }),
    deletedPayloads: z.number().int().nonnegative(),
    deletedSupportBundle: z.boolean(),
    deletedTombstones: z.number().int().nonnegative()
  })
  .strict();

export const dashboardSessionDeleteAcceptedSchema = z
  .object({
    workspaceId: z.string().min(1),
    sessionIdHash: z.string().min(1),
    deletedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Expected an ISO-compatible date string"
    })
  })
  .strict();

export const dashboardIngestResultSchema = z
  .object({
    ok: z.literal(true),
    endpoint: z.literal("POST /api/dashboard/ingest"),
    schemaVersion: z.literal(CLOUD_API_VERSION),
    data: dashboardIngestAcceptedSchema
  })
  .strict();

export const dashboardSupportBundleResultSchema = z
  .object({
    ok: z.literal(true),
    endpoint: z.literal("POST /api/dashboard/support-bundles"),
    schemaVersion: z.literal(CLOUD_API_VERSION),
    data: dashboardSupportBundleAcceptedSchema
  })
  .strict();

export const dashboardSupportExportResultSchema = z
  .object({
    ok: z.literal(true),
    endpoint: z.literal("GET /api/dashboard/support-export"),
    schemaVersion: z.literal(CLOUD_API_VERSION),
    data: dashboardSupportSafeExportSchema
  })
  .strict();

export const dashboardRetentionUpdateResultSchema = z
  .object({
    ok: z.literal(true),
    endpoint: z.literal("PATCH /api/dashboard/workspaces/:id/retention"),
    schemaVersion: z.literal(CLOUD_API_VERSION),
    data: dashboardRetentionUpdateAcceptedSchema
  })
  .strict();

export const dashboardWorkspaceDataDeleteResultSchema = z
  .object({
    ok: z.literal(true),
    endpoint: z.literal("DELETE /api/dashboard/workspaces/:id/data"),
    schemaVersion: z.literal(CLOUD_API_VERSION),
    data: dashboardWorkspaceDataDeleteAcceptedSchema
  })
  .strict();

export const dashboardSessionDeleteResultSchema = z
  .object({
    ok: z.literal(true),
    endpoint: z.literal("DELETE /api/dashboard/sessions/:id"),
    schemaVersion: z.literal(CLOUD_API_VERSION),
    data: dashboardSessionDeleteAcceptedSchema
  })
  .strict();

export type CloudEndpoint = z.infer<typeof cloudEndpointSchema>;
export type CloudErrorCode = z.infer<typeof cloudErrorCodeSchema>;
export type EntitlementStatus = z.infer<typeof entitlementStatusSchema>;
export type DetectorPackSummary = z.infer<typeof detectorPackSummarySchema>;
export type DetectorPackList = z.infer<typeof detectorPackListSchema>;
export type ProEngineMetadata = z.infer<typeof proEngineMetadataSchema>;
export type UploadAccepted = z.infer<typeof uploadAcceptedSchema>;
export type DashboardIngestAccepted = z.infer<
  typeof dashboardIngestAcceptedSchema
>;
export type DashboardSupportBundleAccepted = z.infer<
  typeof dashboardSupportBundleAcceptedSchema
>;
export type DashboardSupportSafeExport = z.infer<
  typeof dashboardSupportSafeExportSchema
>;
export type DashboardRetentionUpdateAccepted = z.infer<
  typeof dashboardRetentionUpdateAcceptedSchema
>;
export type DashboardWorkspaceDataDeleteAccepted = z.infer<
  typeof dashboardWorkspaceDataDeleteAcceptedSchema
>;
export type DashboardSessionDeleteAccepted = z.infer<
  typeof dashboardSessionDeleteAcceptedSchema
>;

export type CloudApiError = {
  code: CloudErrorCode;
  message: string;
  retryAfterMs?: number;
};

export type CloudApiResult<T> =
  | {
      ok: true;
      endpoint: CloudEndpoint;
      status: number;
      remoteContacted: true;
      tokenHash: string;
      data: T;
    }
  | {
      ok: false;
      endpoint: CloudEndpoint;
      status?: number;
      remoteContacted: boolean;
      tokenHash?: string;
      error: CloudApiError;
    };

export type CloudApiRequest = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  endpoint: CloudEndpoint;
  origin: string;
  headers: Record<string, string>;
  body?: unknown;
};

export type CloudApiResponse = {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
};

export type CloudTransport = (
  request: CloudApiRequest
) => Promise<CloudApiResponse> | CloudApiResponse;

export type CloudClientOptions = {
  origin: string;
  token?: string;
  allowedOrigins?: string[];
  transport?: CloudTransport;
  offline?: boolean;
};

export type CloudClient = {
  getEntitlementStatus(): Promise<CloudApiResult<EntitlementStatus>>;
  listDetectorPacks(): Promise<CloudApiResult<DetectorPackList>>;
  getDetectorPackManifest(
    packId: string
  ): Promise<
    CloudApiResult<{ schemaVersion: 1; manifest: DetectorPackManifest }>
  >;
  getProEngineMetadata(): Promise<CloudApiResult<ProEngineMetadata>>;
  uploadSessionSummary(
    payloads: SyncPayload[]
  ): Promise<CloudApiResult<UploadAccepted>>;
  uploadSupportBundle(
    payload: SupportBundlePayload
  ): Promise<CloudApiResult<UploadAccepted>>;
  uploadDashboardIngest(input: {
    orgId: string;
    workspaceId: string;
    payloads: SyncPayload[];
  }): Promise<CloudApiResult<DashboardIngestAccepted>>;
  getDashboardSupportExport(input: {
    orgId: string;
    workspaceId: string;
  }): Promise<CloudApiResult<DashboardSupportSafeExport>>;
  uploadDashboardSupportBundle(input: {
    orgId: string;
    workspaceId: string;
    supportBundle: unknown;
  }): Promise<CloudApiResult<DashboardSupportBundleAccepted>>;
  updateDashboardRetention(input: {
    orgId: string;
    workspaceId: string;
    retentionDays: number;
    reason?: string;
    now?: string;
  }): Promise<CloudApiResult<DashboardRetentionUpdateAccepted>>;
  deleteDashboardWorkspaceData(input: {
    orgId: string;
    workspaceId: string;
    reason?: string;
    now?: string;
  }): Promise<CloudApiResult<DashboardWorkspaceDataDeleteAccepted>>;
  deleteDashboardSession(input: {
    orgId: string;
    workspaceId: string;
    sessionId: string;
    reason?: string;
    now?: string;
  }): Promise<CloudApiResult<DashboardSessionDeleteAccepted>>;
};

export type MockCloudTransport = CloudTransport & {
  requests(): CloudApiRequest[];
};

export type MockCloudFixture = {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
};

export function createCloudClient(options: CloudClientOptions): CloudClient {
  const origin = normalizeOrigin(options.origin);
  const allowedOrigins = new Set(
    (options.allowedOrigins ?? []).map(normalizeOrigin)
  );
  const token = options.token?.trim();
  const tokenHash = token ? hashCloudToken(token) : undefined;

  async function request<T>(
    endpoint: CloudEndpoint,
    method: CloudApiRequest["method"],
    requestPath: string,
    responseSchema: z.ZodType<T>,
    body?: unknown
  ): Promise<CloudApiResult<T>> {
    if (!token) {
      return errorResult(endpoint, false, {
        code: "missing-token",
        message:
          "No cloud token is available. Local monitoring remains available."
      });
    }
    const requestTokenHash = hashCloudToken(token);

    if (!allowedOrigins.has(origin)) {
      return errorResult(
        endpoint,
        false,
        {
          code: "origin-not-allowed",
          message:
            "Cloud token was not sent because the API origin is not allow-listed."
        },
        requestTokenHash
      );
    }

    if (options.offline === true) {
      return errorResult(
        endpoint,
        false,
        {
          code: "offline",
          message:
            "Cloud API is offline or disabled. Local monitoring remains available."
        },
        requestTokenHash
      );
    }
    const transport = options.transport ?? fetchCloudTransport;

    const requestInput: CloudApiRequest = {
      method,
      path: requestPath,
      endpoint,
      origin,
      headers: {
        Authorization: `Bearer ${token}`,
        "OnPath-Client": "source-build"
      },
      body
    };

    let response: CloudApiResponse;
    try {
      response = await transport(requestInput);
    } catch {
      return errorResult(
        endpoint,
        true,
        {
          code: "service-unavailable",
          message:
            "Cloud API request failed. Local monitoring remains available."
        },
        requestTokenHash
      );
    }

    const mappedError = cloudErrorFromStatus(response.status, response.headers);
    if (mappedError) {
      return errorResult(
        endpoint,
        true,
        mappedError,
        requestTokenHash,
        response.status
      );
    }

    const parsed = responseSchema.safeParse(response.body);
    if (!parsed.success) {
      return errorResult(
        endpoint,
        true,
        {
          code: "invalid-response",
          message: "Cloud API response did not match the public schema."
        },
        requestTokenHash,
        response.status
      );
    }

    return {
      ok: true,
      endpoint,
      status: response.status,
      remoteContacted: true,
      tokenHash: requestTokenHash,
      data: parsed.data
    };
  }

  return {
    getEntitlementStatus: () =>
      request(
        "GET /v1/entitlements/status",
        "GET",
        "/v1/entitlements/status",
        entitlementStatusSchema
      ),
    listDetectorPacks: () =>
      request(
        "GET /v1/detector-packs",
        "GET",
        "/v1/detector-packs",
        detectorPackListSchema
      ),
    getDetectorPackManifest: async (packId) => {
      if (!/^[A-Za-z0-9._-]+$/u.test(packId)) {
        return errorResult(
          "GET /v1/detector-packs/{id}/manifest",
          false,
          {
            code: "invalid-request",
            message: "Detector pack ID contains unsupported characters."
          },
          tokenHash
        );
      }
      const result = await request(
        "GET /v1/detector-packs/{id}/manifest",
        "GET",
        `/v1/detector-packs/${encodeURIComponent(packId)}/manifest`,
        detectorPackManifestResponseSchema
      );
      if (!result.ok) {
        return result;
      }
      return {
        ...result,
        data: {
          schemaVersion: 1 as const,
          manifest: result.data.manifest as DetectorPackManifest
        }
      };
    },
    getProEngineMetadata: () =>
      request(
        "GET /v1/pro-engine/metadata",
        "GET",
        "/v1/pro-engine/metadata",
        proEngineMetadataSchema
      ),
    uploadSessionSummary: (payloads) => {
      const body = buildSyncSessionSummaryUpload(payloads);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      return request(
        "POST /v1/sync/session-summary",
        "POST",
        "/v1/sync/session-summary",
        uploadAcceptedSchema,
        body.body
      );
    },
    uploadSupportBundle: (payload) => {
      const body = buildSupportBundleUpload(payload);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      return request(
        "POST /v1/support/bundle",
        "POST",
        "/v1/support/bundle",
        uploadAcceptedSchema,
        body.body
      );
    },
    uploadDashboardIngest: async (input) => {
      const body = buildDashboardIngestUpload(input);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      const result = await request(
        "POST /api/dashboard/ingest",
        "POST",
        "/api/dashboard/ingest",
        dashboardIngestResultSchema,
        body.body
      );
      return unwrapDashboardResult(result);
    },
    getDashboardSupportExport: async (input) => {
      if (!input.orgId || !input.workspaceId) {
        return errorResult("GET /api/dashboard/support-export", false, {
          code: "invalid-request",
          message: "Dashboard support export requires org/workspace metadata."
        });
      }
      const result = await request(
        "GET /api/dashboard/support-export",
        "GET",
        `/api/dashboard/support-export?orgId=${encodeURIComponent(
          input.orgId
        )}&workspaceId=${encodeURIComponent(input.workspaceId)}`,
        dashboardSupportExportResultSchema
      );
      return unwrapDashboardResult(result);
    },
    uploadDashboardSupportBundle: async (input) => {
      const body = buildDashboardSupportBundleUpload(input);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      const result = await request(
        "POST /api/dashboard/support-bundles",
        "POST",
        "/api/dashboard/support-bundles",
        dashboardSupportBundleResultSchema,
        body.body
      );
      return unwrapDashboardResult(result);
    },
    updateDashboardRetention: async (input) => {
      const body = buildDashboardRetentionUpdate(input);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      const result = await request(
        "PATCH /api/dashboard/workspaces/{id}/retention",
        "PATCH",
        `/api/dashboard/workspaces/${encodeURIComponent(
          input.workspaceId
        )}/retention?orgId=${encodeURIComponent(input.orgId)}`,
        dashboardRetentionUpdateResultSchema,
        body.body
      );
      return unwrapDashboardResult(result);
    },
    deleteDashboardWorkspaceData: async (input) => {
      const body = buildDashboardWorkspaceDataDelete(input);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      const result = await request(
        "DELETE /api/dashboard/workspaces/{id}/data",
        "DELETE",
        `/api/dashboard/workspaces/${encodeURIComponent(
          input.workspaceId
        )}/data?orgId=${encodeURIComponent(input.orgId)}`,
        dashboardWorkspaceDataDeleteResultSchema,
        body.body
      );
      return unwrapDashboardResult(result);
    },
    deleteDashboardSession: async (input) => {
      const body = buildDashboardSessionDelete(input);
      if (!body.ok) {
        return Promise.resolve(body.result);
      }
      const result = await request(
        "DELETE /api/dashboard/sessions/{id}",
        "DELETE",
        `/api/dashboard/sessions/${encodeURIComponent(
          input.sessionId
        )}?orgId=${encodeURIComponent(
          input.orgId
        )}&workspaceId=${encodeURIComponent(input.workspaceId)}`,
        dashboardSessionDeleteResultSchema,
        body.body
      );
      return unwrapDashboardResult(result);
    }
  };
}

async function fetchCloudTransport(
  request: CloudApiRequest
): Promise<CloudApiResponse> {
  const headers = { ...request.headers };
  if (request.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(new URL(request.path, request.origin), {
    method: request.method,
    headers,
    body: request.body === undefined ? undefined : JSON.stringify(request.body)
  });
  const text = await response.text();
  let body: unknown;
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    body
  };
}

export function createDisabledCloudClient(): CloudClient {
  return createCloudClient({
    origin: "https://cloud.onpath.invalid",
    offline: true
  });
}

export function createMockCloudTransport(
  fixtures: Record<string, MockCloudFixture>
): MockCloudTransport {
  const captured: CloudApiRequest[] = [];
  const transport = ((request: CloudApiRequest): CloudApiResponse => {
    captured.push(request);
    const key = `${request.method} ${request.path}`;
    return (
      fixtures[key] ?? {
        status: 503,
        body: {
          message: "No local mock fixture configured."
        }
      }
    );
  }) as MockCloudTransport;
  transport.requests = () => [...captured];
  return transport;
}

export function buildSyncSessionSummaryUpload(
  payloads: unknown
):
  | { ok: true; body: { schemaVersion: 1; payloads: SyncPayload[] } }
  | { ok: false; result: CloudApiResult<UploadAccepted> } {
  try {
    const validated = validateSyncPayloads(payloads);
    assertNoRawSensitiveSyncFields(validated);
    return {
      ok: true,
      body: syncSessionSummaryUploadSchema.parse({
        schemaVersion: CLOUD_API_VERSION,
        payloads: validated
      }) as { schemaVersion: 1; payloads: SyncPayload[] }
    };
  } catch {
    return {
      ok: false,
      result: errorResult("POST /v1/sync/session-summary", false, {
        code: "invalid-request",
        message: "Sync upload payload must be a redacted Phase 9 sync summary."
      })
    };
  }
}

export function buildSupportBundleUpload(
  payload: unknown
):
  | { ok: true; body: { schemaVersion: 1; payload: SupportBundlePayload } }
  | { ok: false; result: CloudApiResult<UploadAccepted> } {
  const parsed = supportBundlePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      result: errorResult("POST /v1/support/bundle", false, {
        code: "invalid-request",
        message:
          "Support bundle upload requires an explicit support-bundle payload."
      })
    };
  }

  return {
    ok: true,
    body: supportBundleUploadSchema.parse({
      schemaVersion: CLOUD_API_VERSION,
      payload: parsed.data
    }) as { schemaVersion: 1; payload: SupportBundlePayload }
  };
}

export function buildDashboardIngestUpload(input: {
  orgId: string;
  workspaceId: string;
  payloads: unknown;
}):
  | {
      ok: true;
      body: {
        schemaVersion: 1;
        orgId: string;
        workspaceId: string;
        payloads: SyncPayload[];
      };
    }
  | { ok: false; result: CloudApiResult<DashboardIngestAccepted> } {
  try {
    const payloads = validateSyncPayloads(input.payloads);
    assertNoRawSensitiveSyncFields(payloads);
    if (!input.orgId || !input.workspaceId) {
      throw new Error("Missing dashboard organization or workspace.");
    }
    return {
      ok: true,
      body: {
        schemaVersion: CLOUD_API_VERSION,
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        payloads
      }
    };
  } catch {
    return {
      ok: false,
      result: errorResult("POST /api/dashboard/ingest", false, {
        code: "invalid-request",
        message:
          "Dashboard ingest requires redacted sync payloads plus org/workspace metadata."
      })
    };
  }
}

export function buildDashboardSupportBundleUpload(input: {
  orgId: string;
  workspaceId: string;
  supportBundle: unknown;
}):
  | {
      ok: true;
      body: {
        schemaVersion: 1;
        orgId: string;
        workspaceId: string;
        supportBundle: unknown;
      };
    }
  | { ok: false; result: CloudApiResult<DashboardSupportBundleAccepted> } {
  if (!input.orgId || !input.workspaceId) {
    return {
      ok: false,
      result: errorResult("POST /api/dashboard/support-bundles", false, {
        code: "invalid-request",
        message: "Dashboard support upload requires org/workspace metadata."
      })
    };
  }
  try {
    const text = JSON.stringify(input.supportBundle);
    if (
      /\/Users\//u.test(text) ||
      /events\.sqlite/u.test(text) ||
      /commandText/iu.test(text) ||
      /token\s*[:=]/iu.test(text)
    ) {
      throw new Error("Unsafe dashboard support bundle.");
    }
    return {
      ok: true,
      body: {
        schemaVersion: CLOUD_API_VERSION,
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        supportBundle: input.supportBundle
      }
    };
  } catch {
    return {
      ok: false,
      result: errorResult("POST /api/dashboard/support-bundles", false, {
        code: "invalid-request",
        message:
          "Dashboard support upload requires a redacted support bundle summary."
      })
    };
  }
}

export function buildDashboardRetentionUpdate(input: {
  orgId: string;
  workspaceId: string;
  retentionDays: number;
  reason?: string;
  now?: string;
}):
  | {
      ok: true;
      body: {
        retentionDays: number;
        reason?: string;
        now?: string;
      };
    }
  | { ok: false; result: CloudApiResult<DashboardRetentionUpdateAccepted> } {
  if (!input.orgId || !input.workspaceId) {
    return {
      ok: false,
      result: errorResult(
        "PATCH /api/dashboard/workspaces/{id}/retention",
        false,
        {
          code: "invalid-request",
          message: "Dashboard retention update requires org/workspace metadata."
        }
      )
    };
  }
  if (
    !Number.isInteger(input.retentionDays) ||
    input.retentionDays < 1 ||
    input.retentionDays > 365
  ) {
    return {
      ok: false,
      result: errorResult(
        "PATCH /api/dashboard/workspaces/{id}/retention",
        false,
        {
          code: "invalid-request",
          message: "Dashboard retentionDays must be between 1 and 365."
        }
      )
    };
  }
  return {
    ok: true,
    body: optionalMutationBody({
      retentionDays: input.retentionDays,
      reason: input.reason,
      now: input.now
    })
  };
}

export function buildDashboardWorkspaceDataDelete(input: {
  orgId: string;
  workspaceId: string;
  reason?: string;
  now?: string;
}):
  | {
      ok: true;
      body: {
        reason?: string;
        now?: string;
      };
    }
  | {
      ok: false;
      result: CloudApiResult<DashboardWorkspaceDataDeleteAccepted>;
    } {
  if (!input.orgId || !input.workspaceId) {
    return {
      ok: false,
      result: errorResult("DELETE /api/dashboard/workspaces/{id}/data", false, {
        code: "invalid-request",
        message:
          "Dashboard workspace data deletion requires org/workspace metadata."
      })
    };
  }
  return {
    ok: true,
    body: optionalMutationBody({ reason: input.reason, now: input.now })
  };
}

export function buildDashboardSessionDelete(input: {
  orgId: string;
  workspaceId: string;
  sessionId: string;
  reason?: string;
  now?: string;
}):
  | {
      ok: true;
      body: {
        reason?: string;
        now?: string;
      };
    }
  | { ok: false; result: CloudApiResult<DashboardSessionDeleteAccepted> } {
  if (!input.orgId || !input.workspaceId || !input.sessionId) {
    return {
      ok: false,
      result: errorResult("DELETE /api/dashboard/sessions/{id}", false, {
        code: "invalid-request",
        message:
          "Dashboard session deletion requires org/workspace/session metadata."
      })
    };
  }
  return {
    ok: true,
    body: optionalMutationBody({ reason: input.reason, now: input.now })
  };
}

function optionalMutationBody<T extends Record<string, unknown>>(input: T): T {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  ) as T;
}

function unwrapDashboardResult<T>(
  result: CloudApiResult<{ data: T }>
): CloudApiResult<T> {
  if (!result.ok) return result;
  return {
    ...result,
    data: result.data.data
  };
}

export function hashCloudToken(token: string): string {
  return hashString(token.trim()).slice(0, 16);
}

export function redactCloudSecrets(text: string): string {
  return redactSecrets(text).replace(
    /\b(?:ags_|onpath_dashboard_)[A-Za-z0-9._-]{16,}\b/gu,
    CLOUD_API_TOKEN_REDACTION
  );
}

export function safeCloudResultJson(result: unknown): string {
  return JSON.stringify(JSON.parse(redactCloudSecrets(JSON.stringify(result))));
}

export function assertNoHostedCloudImplementationBundled(
  files: string[]
): boolean {
  return files.every(
    (file) =>
      !/(^|\/)(cloud-service|hosted-api|entitlement-service|cloud-dashboard)(\/|$)/u.test(
        file
      )
  );
}

function normalizeOrigin(origin: string): string {
  const parsed = new URL(origin);
  if (parsed.protocol !== "https:") {
    throw new Error("Cloud API origin must use https.");
  }
  parsed.pathname = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/$/u, "");
}

function cloudErrorFromStatus(
  status: number,
  headers: Record<string, string> = {}
): CloudApiError | undefined {
  if (status >= 200 && status < 300) {
    return undefined;
  }
  if (status === 401) {
    return {
      code: "expired-token",
      message: "Cloud token is missing, expired, or rejected."
    };
  }
  if (status === 403) {
    return {
      code: "unsupported-plan",
      message: "Current cloud plan does not include this feature."
    };
  }
  if (status === 429) {
    return {
      code: "rate-limited",
      retryAfterMs: retryAfterMs(headers),
      message: "Cloud API rate limit reached."
    };
  }
  return {
    code: "service-unavailable",
    message: "Cloud API service is unavailable."
  };
}

function retryAfterMs(headers: Record<string, string>): number | undefined {
  const value = headers["Retry-After"] ?? headers["retry-after"];
  if (!value) {
    return undefined;
  }
  const seconds = Number.parseInt(value, 10);
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

function errorResult<T>(
  endpoint: CloudEndpoint,
  remoteContacted: boolean,
  error: CloudApiError,
  tokenHash?: string,
  status?: number
): CloudApiResult<T> {
  return {
    ok: false,
    endpoint,
    status,
    remoteContacted,
    tokenHash,
    error
  };
}
