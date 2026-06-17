import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { validateSyncPayloads } from "@onpath/sync-client";

import { organizationAnalyticsSummarySchema } from "./index.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  ".."
);
const fixtureRoot = path.join(repoRoot, "examples", "dashboard-contract");

function readJson(fileName: string): unknown {
  return JSON.parse(readFileSync(path.join(fixtureRoot, fileName), "utf8"));
}

function assertNoRawDashboardData(value: unknown): void {
  const text = JSON.stringify(value);
  const forbidden = [
    /\/Users\//,
    /\.onpath\/events\.sqlite/,
    /events\.sqlite/,
    /api[_-]?key/i,
    /Bearer\s+[A-Za-z0-9._-]+/i,
    /commandText/i,
    /"sourceSnippet"\s*:/i,
    /"sourceSnippetText"\s*:/i,
    /"localPath"\s*:/i,
    /"filePath"\s*:/i,
    /privateRepo/i,
    /"path"\s*:/i,
    /"summary":/i,
    /"title":/i
  ];
  for (const pattern of forbidden) {
    expect(text, `fixture contains ${pattern}`).not.toMatch(pattern);
  }
}

describe("dashboard contract fixtures", () => {
  it("keeps sync preview fixtures aligned with current sync payload schemas", () => {
    const payloads = validateSyncPayloads(readJson("sync-preview.sample.json"));

    expect(payloads.map((payload) => payload.payloadClass)).toEqual([
      "finding-summary",
      "report-summary",
      "policy-decision",
      "finding-summary"
    ]);
    expect(
      payloads.every(
        (payload) =>
          payload.rawIncluded === false &&
          payload.destination === "official-cloud" &&
          payload.redactionMode === "strict"
      )
    ).toBe(true);
  });

  it("keeps analytics fixtures aligned with current aggregate schemas", () => {
    const summary = organizationAnalyticsSummarySchema.parse(
      readJson("analytics-summary.sample.json")
    );

    expect(summary.sessionsMonitored.key).toBe("sessions-monitored");
    expect(summary.findingsByDetector.map((metric) => metric.key)).toContain(
      "repeated-failure-output"
    );
    expect(summary.stuckLoopRate.suppressed).toBe(false);
  });

  it("keeps support bundle fixtures strict-redacted and dashboard-safe", () => {
    const bundle = readJson("support-bundle.sample.json") as {
      redaction?: Record<string, unknown>;
      runtime?: Record<string, unknown>;
      privacy?: Record<string, unknown>;
    };

    expect(bundle.runtime?.remoteContacted).toBe(false);
    expect(bundle.redaction?.rawIncluded).toBe(false);
    expect(bundle.redaction?.rawSqliteIncluded).toBe(false);
    expect(bundle.redaction?.rawTerminalIncluded).toBe(false);
    expect(bundle.redaction?.rawCommandIncluded).toBe(false);
    expect(bundle.redaction?.rawLocalPathsIncluded).toBe(false);
    expect(bundle.redaction?.sourceSnippetsIncluded).toBe(false);
    expect(bundle.privacy?.ok).toBe(true);
  });

  it("keeps expanded dashboard state variants schema-aligned and private", () => {
    const variantRoot = path.join(fixtureRoot, "variants");
    const variants = readdirSync(variantRoot)
      .filter((name) => name.endsWith(".sample.json"))
      .sort();

    expect(variants).toEqual([
      "deleted-session.sample.json",
      "multi-workspace.sample.json",
      "no-data.sample.json",
      "suppressed-analytics.sample.json",
      "sync-failure.sample.json"
    ]);

    for (const variant of variants) {
      const parsed = JSON.parse(
        readFileSync(path.join(variantRoot, variant), "utf8")
      ) as {
        syncPreview?: unknown;
        analyticsSummary?: unknown;
        supportBundle?: unknown;
      };

      assertNoRawDashboardData(parsed);
      expect(Array.isArray(parsed.syncPreview), variant).toBe(true);
      validateSyncPayloads(parsed.syncPreview);
      organizationAnalyticsSummarySchema.parse(parsed.analyticsSummary);

      if (parsed.supportBundle) {
        const bundle = parsed.supportBundle as {
          redaction?: Record<string, unknown>;
          runtime?: Record<string, unknown>;
        };
        expect(bundle.runtime?.remoteContacted, variant).toBe(false);
        expect(bundle.redaction?.rawIncluded, variant).toBe(false);
        expect(bundle.redaction?.rawSqliteIncluded, variant).toBe(false);
        expect(bundle.redaction?.rawTerminalIncluded, variant).toBe(false);
        expect(bundle.redaction?.rawCommandIncluded, variant).toBe(false);
        expect(bundle.redaction?.rawLocalPathsIncluded, variant).toBe(false);
        expect(bundle.redaction?.sourceSnippetsIncluded, variant).toBe(false);
      }
    }
  });
});
