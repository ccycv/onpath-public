import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";
import { z } from "zod";

import {
  type OnPathEvent,
  type DetectorFindingPayload,
  hashJson,
  hashString,
  redactPath,
  redactSensitiveText,
  validateEvent
} from "@onpath/core";

export const IDE_PROTOCOL_VERSION = 1;

export const ideCapabilityManifestSchema = z
  .object({
    protocolVersion: z.literal(IDE_PROTOCOL_VERSION),
    readOnly: z.literal(true),
    offline: z.literal(true),
    dataSources: z.array(
      z.enum(["markdown-report", "sqlite-event-store", "local-mcp-read"])
    ),
    capabilities: z.array(
      z.enum([
        "read-session",
        "list-findings",
        "read-report",
        "read-recovery-prompt"
      ])
    ),
    prohibitedCapabilities: z.array(
      z.enum([
        "pty-write",
        "shell-execution",
        "remote-execution",
        "default-upload",
        "policy-mutation"
      ])
    )
  })
  .strict();

export const ideFindingViewSchema = z
  .object({
    findingId: z.string().min(1),
    detectorId: z.string().min(1),
    severity: z.enum(["info", "warning", "critical"]),
    confidence: z.number().min(0).max(1),
    title: z.string().min(1),
    summary: z.string().min(1),
    evidenceEventIds: z.array(z.string().min(1)),
    evidenceEventCount: z.number().int().nonnegative(),
    recoveryPrompt: z.string().optional(),
    attempts: z.number().int().positive().optional(),
    elapsedMs: z.number().int().nonnegative().optional(),
    commandHash: z.string().optional(),
    outputSignature: z.string().optional(),
    reportPathHash: z.string().optional(),
    reportPath: z.string().optional()
  })
  .strict();

export const ideReportViewSchema = z
  .object({
    reportId: z.string().min(1),
    generatedAt: z.string().min(1),
    pathHash: z.string().min(1),
    path: z.string().optional(),
    text: z.string().optional()
  })
  .strict();

export const ideSessionSnapshotSchema = z
  .object({
    protocolVersion: z.literal(IDE_PROTOCOL_VERSION),
    source: z.literal("local-onpath"),
    readOnly: z.literal(true),
    offline: z.literal(true),
    remoteContacted: z.literal(false),
    session: z.object({
      id: z.string().min(1),
      startedAt: z.string().min(1),
      endedAt: z.string().nullable(),
      cwdHash: z.string().min(1),
      commandHash: z.string().min(1),
      adapterName: z.string().min(1),
      status: z.string().min(1)
    }),
    findings: z.array(ideFindingViewSchema),
    reports: z.array(ideReportViewSchema),
    activation: z.object({
      status: z.enum(["ready", "missing-session", "missing-report"]),
      message: z.string().min(1)
    }),
    capabilityManifest: ideCapabilityManifestSchema
  })
  .strict();

export type IdeCapabilityManifest = z.infer<typeof ideCapabilityManifestSchema>;
export type IdeFindingView = z.infer<typeof ideFindingViewSchema>;
export type IdeReportView = z.infer<typeof ideReportViewSchema>;
export type IdeSessionSnapshot = z.infer<typeof ideSessionSnapshotSchema>;

export type BuildIdeSnapshotOptions = {
  databasePath: string;
  sessionId: string;
  includeReportText?: boolean;
  includeLocalReportPath?: boolean;
};

export type BuildIdeSnapshotFromEventsOptions = {
  session: {
    id: string;
    startedAt: string;
    endedAt: string | null;
    cwd: string;
    command: string[];
    adapterName: string;
    status: string;
  };
  events: OnPathEvent[];
  reports?: Array<{
    id: string;
    generatedAt: string;
    path: string;
  }>;
  includeReportText?: boolean;
  includeLocalReportPath?: boolean;
};

type SessionRow = {
  id: string;
  started_at: string;
  ended_at: string | null;
  cwd: string;
  command_json: string;
  adapter_name: string;
  status: string;
};

type EventRow = {
  id: string;
  session_id: string;
  type: string;
  source: string;
  occurred_at: string;
  payload_json: string;
};

type ReportRow = {
  id: string;
  session_id: string;
  generated_at: string;
  path: string;
};

export function createIdeCapabilityManifest(): IdeCapabilityManifest {
  return ideCapabilityManifestSchema.parse({
    protocolVersion: IDE_PROTOCOL_VERSION,
    readOnly: true,
    offline: true,
    dataSources: ["markdown-report", "sqlite-event-store", "local-mcp-read"],
    capabilities: [
      "read-session",
      "list-findings",
      "read-report",
      "read-recovery-prompt"
    ],
    prohibitedCapabilities: [
      "pty-write",
      "shell-execution",
      "remote-execution",
      "default-upload",
      "policy-mutation"
    ]
  });
}

export function assertNoIdeExecutionCapabilities(
  manifest: IdeCapabilityManifest
): void {
  const forbidden = new Set([
    "pty-write",
    "shell-execution",
    "remote-execution",
    "default-upload",
    "policy-mutation"
  ]);
  for (const capability of manifest.capabilities) {
    if (forbidden.has(capability)) {
      throw new Error(
        `IDE manifest exposes forbidden capability ${capability}.`
      );
    }
  }
}

export function buildIdeSnapshot(
  options: BuildIdeSnapshotOptions
): IdeSessionSnapshot {
  if (!existsSync(options.databasePath)) {
    return missingSessionSnapshot(options.sessionId);
  }

  const db = new Database(options.databasePath, {
    readonly: true,
    fileMustExist: true
  });
  try {
    const session = readSession(db, options.sessionId);
    if (!session) {
      return missingSessionSnapshot(options.sessionId);
    }
    return buildIdeSnapshotFromEvents({
      session,
      events: readEvents(db, options.sessionId),
      reports: readReports(db, options.sessionId),
      includeReportText: options.includeReportText,
      includeLocalReportPath: options.includeLocalReportPath
    });
  } finally {
    db.close();
  }
}

export function buildIdeSnapshotFromEvents(
  options: BuildIdeSnapshotFromEventsOptions
): IdeSessionSnapshot {
  const reports = buildReportViews(options);
  const reportPathHash = reports[0]?.pathHash;
  const findings = options.events
    .filter(
      (event): event is OnPathEvent & { type: "detector.finding" } =>
        event.type === "detector.finding"
    )
    .map((event) =>
      findingToIdeView(event.payload, {
        reportPathHash,
        reportPath: options.includeLocalReportPath
          ? reports[0]?.path
          : undefined
      })
    );

  const missingReport =
    options.includeReportText === true &&
    (options.reports ?? []).some((report) => !existsSync(report.path));

  return ideSessionSnapshotSchema.parse({
    protocolVersion: IDE_PROTOCOL_VERSION,
    source: "local-onpath",
    readOnly: true,
    offline: true,
    remoteContacted: false,
    session: {
      id: options.session.id,
      startedAt: options.session.startedAt,
      endedAt: options.session.endedAt,
      cwdHash: redactPath(options.session.cwd),
      commandHash: hashJson(options.session.command),
      adapterName: options.session.adapterName,
      status: options.session.status
    },
    findings,
    reports,
    activation: {
      status: missingReport ? "missing-report" : "ready",
      message: missingReport
        ? "IDE snapshot loaded, but one or more report files were missing."
        : "IDE snapshot loaded from local OnPath data."
    },
    capabilityManifest: createIdeCapabilityManifest()
  });
}

export function readIdeReportText(reportPath: string): string {
  return readFileSync(reportPath, "utf8");
}

export function renderIdeSnapshot(snapshot: IdeSessionSnapshot): string {
  return `${JSON.stringify(ideSessionSnapshotSchema.parse(snapshot), null, 2)}\n`;
}

export function validateIdeSnapshot(snapshot: unknown): IdeSessionSnapshot {
  return ideSessionSnapshotSchema.parse(snapshot);
}

function findingToIdeView(
  finding: DetectorFindingPayload,
  report: { reportPathHash?: string; reportPath?: string }
): IdeFindingView {
  return ideFindingViewSchema.parse({
    findingId: finding.findingId,
    detectorId: finding.detectorId,
    severity: finding.severity,
    confidence: finding.confidence,
    title: sanitizeIdeText(finding.title),
    summary: sanitizeIdeText(finding.summary, finding.commandHash),
    evidenceEventIds: finding.evidenceEventIds,
    evidenceEventCount: finding.evidenceEventIds.length,
    recoveryPrompt: finding.recoveryPrompt
      ? sanitizeIdeText(finding.recoveryPrompt, finding.commandHash)
      : undefined,
    attempts: finding.attempts,
    elapsedMs: finding.elapsedMs,
    commandHash: finding.commandHash,
    outputSignature: finding.outputSignature,
    reportPathHash: report.reportPathHash,
    reportPath: report.reportPath
  });
}

function sanitizeIdeText(text: string, commandHash?: string): string {
  const commandReplacement = commandHash
    ? `[command:${commandHash.slice(0, 16)}]`
    : "[command]";

  return redactSensitiveText(text)
    .replace(/Command:\s*[^\n]+/gu, `Command: ${commandReplacement}`)
    .split(/\n/gu)
    .map((line) =>
      /^Failure:/u.test(line) ? "Failure: [failure-excerpt-redacted]" : line
    )
    .join("\n");
}

function buildReportViews(
  options: BuildIdeSnapshotFromEventsOptions
): IdeReportView[] {
  return (options.reports ?? []).map((report) =>
    ideReportViewSchema.parse({
      reportId: report.id,
      generatedAt: report.generatedAt,
      pathHash: redactPath(path.resolve(report.path)),
      path: options.includeLocalReportPath ? report.path : undefined,
      text:
        options.includeReportText === true && existsSync(report.path)
          ? readIdeReportText(report.path)
          : undefined
    })
  );
}

function missingSessionSnapshot(sessionId: string): IdeSessionSnapshot {
  return ideSessionSnapshotSchema.parse({
    protocolVersion: IDE_PROTOCOL_VERSION,
    source: "local-onpath",
    readOnly: true,
    offline: true,
    remoteContacted: false,
    session: {
      id: sessionId,
      startedAt: "unknown",
      endedAt: null,
      cwdHash: hashString("missing-session"),
      commandHash: hashString("missing-session"),
      adapterName: "unknown",
      status: "missing"
    },
    findings: [],
    reports: [],
    activation: {
      status: "missing-session",
      message: "No local OnPath session was found for this ID."
    },
    capabilityManifest: createIdeCapabilityManifest()
  });
}

function readSession(
  db: Database.Database,
  sessionId: string
): BuildIdeSnapshotFromEventsOptions["session"] | undefined {
  const row = db
    .prepare("select * from sessions where id = ?")
    .get(sessionId) as SessionRow | undefined;
  if (!row) {
    return undefined;
  }
  return {
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    cwd: row.cwd,
    command: JSON.parse(row.command_json) as string[],
    adapterName: row.adapter_name,
    status: row.status
  };
}

function readEvents(db: Database.Database, sessionId: string): OnPathEvent[] {
  const rows = db
    .prepare(
      "select * from events where session_id = ? order by occurred_at asc, rowid asc"
    )
    .all(sessionId) as EventRow[];
  return rows.map((row) =>
    validateEvent({
      id: row.id,
      sessionId: row.session_id,
      type: row.type,
      source: row.source,
      occurredAt: row.occurred_at,
      version: 1,
      payload: JSON.parse(row.payload_json) as unknown
    })
  );
}

function readReports(
  db: Database.Database,
  sessionId: string
): BuildIdeSnapshotFromEventsOptions["reports"] {
  const rows = db
    .prepare(
      "select * from reports where session_id = ? order by generated_at asc, rowid asc"
    )
    .all(sessionId) as ReportRow[];
  return rows.map((row) => ({
    id: row.id,
    generatedAt: row.generated_at,
    path: row.path
  }));
}
