import { mkdirSync } from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";

import {
  type OnPathEvent,
  type DetectorFindingPayload,
  createId,
  validateEvent
} from "@onpath/core";

export type EventStoreOptions = {
  databasePath: string;
};

export type SessionRecord = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  cwd: string;
  command: string[];
  adapterName: string;
  status: string;
};

export type StoredFinding = {
  id: string;
  sessionId: string;
  detectorId: string;
  severity: string;
  createdAt: string;
  evidence: unknown;
  recoveryPrompt: string | null;
};

export type StoredReport = {
  id: string;
  sessionId: string;
  generatedAt: string;
  path: string;
};

export type SessionSummary = SessionRecord & {
  eventCount: number;
  findingCount: number;
  reportCount: number;
};

type EventRow = {
  id: string;
  session_id: string;
  type: string;
  source: string;
  occurred_at: string;
  payload_json: string;
  command_hash: string | null;
  output_signature: string | null;
  file_path_hash: string | null;
};

export class EventStore {
  readonly databasePath: string;
  readonly db: Database.Database;

  constructor(options: EventStoreOptions) {
    this.databasePath = options.databasePath;
    mkdirSync(path.dirname(this.databasePath), { recursive: true });
    this.db = new Database(this.databasePath);
    this.db.pragma("busy_timeout = 5000");
    runWithSqliteBusyRetry(() => this.db.pragma("journal_mode = WAL"));
    runWithSqliteBusyRetry(() => this.db.pragma("foreign_keys = ON"));
    runWithSqliteBusyRetry(() => this.initialize());
  }

  close(): void {
    this.db.close();
  }

  appendEvent(input: OnPathEvent): OnPathEvent {
    const event = validateEvent(input);
    const index = extractIndexes(event);

    const insert = this.db.transaction(() => {
      if (event.type === "session.started") {
        this.db
          .prepare(
            `insert or ignore into sessions
              (id, started_at, cwd, command_json, adapter_name, status)
             values (?, ?, ?, ?, ?, ?)`
          )
          .run(
            event.sessionId,
            event.occurredAt,
            event.payload.cwd,
            JSON.stringify(event.payload.command),
            event.payload.adapterName,
            "running"
          );
      }

      this.db
        .prepare(
          `insert into events
            (id, session_id, type, source, occurred_at, payload_json, command_hash, output_signature, file_path_hash)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          event.id,
          event.sessionId,
          event.type,
          event.source,
          event.occurredAt,
          JSON.stringify(event.payload),
          index.commandHash,
          index.outputSignature,
          index.filePathHash
        );

      if (event.type === "session.ended") {
        this.db
          .prepare("update sessions set ended_at = ?, status = ? where id = ?")
          .run(event.occurredAt, event.payload.status, event.sessionId);
      }

      if (event.type === "detector.finding") {
        this.insertFindingPayload(
          event.sessionId,
          event.occurredAt,
          event.payload
        );
      }

      if (event.type === "report.generated") {
        this.db
          .prepare(
            "insert into reports (id, session_id, generated_at, path) values (?, ?, ?, ?)"
          )
          .run(
            createId("rep"),
            event.sessionId,
            event.occurredAt,
            event.payload.path
          );
      }
    });

    insert();
    return event;
  }

  appendEvents(events: OnPathEvent[]): OnPathEvent[] {
    const appendMany = this.db.transaction((items: OnPathEvent[]) =>
      items.map((event) => this.appendEvent(event))
    );
    return appendMany(events);
  }

  listEvents(sessionId: string): OnPathEvent[] {
    const rows = this.db
      .prepare(
        "select * from events where session_id = ? order by occurred_at asc, rowid asc"
      )
      .all(sessionId) as EventRow[];
    return rows.map(rowToEvent);
  }

  getSession(sessionId: string): SessionRecord | undefined {
    const row = this.db
      .prepare("select * from sessions where id = ?")
      .get(sessionId) as
      | {
          id: string;
          started_at: string;
          ended_at: string | null;
          cwd: string;
          command_json: string;
          adapter_name: string;
          status: string;
        }
      | undefined;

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

  listSessions(limit = 20): SessionSummary[] {
    const rows = this.db
      .prepare(
        `select
          sessions.*,
          (select count(*) from events where events.session_id = sessions.id) as event_count,
          (select count(*) from findings where findings.session_id = sessions.id) as finding_count,
          (select count(*) from reports where reports.session_id = sessions.id) as report_count
        from sessions
        order by started_at desc
        limit ?`
      )
      .all(limit) as Array<{
      id: string;
      started_at: string;
      ended_at: string | null;
      cwd: string;
      command_json: string;
      adapter_name: string;
      status: string;
      event_count: number;
      finding_count: number;
      report_count: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      cwd: row.cwd,
      command: JSON.parse(row.command_json) as string[],
      adapterName: row.adapter_name,
      status: row.status,
      eventCount: row.event_count,
      findingCount: row.finding_count,
      reportCount: row.report_count
    }));
  }

  deleteSession(sessionId: string): {
    sessionId: string;
    deleted: boolean;
    eventsDeleted: number;
    findingsDeleted: number;
    reportsDeleted: number;
  } {
    const deleteRows = this.db.transaction(() => {
      const session = this.db
        .prepare("select id from sessions where id = ?")
        .get(sessionId) as { id: string } | undefined;
      if (!session) {
        return {
          sessionId,
          deleted: false,
          eventsDeleted: 0,
          findingsDeleted: 0,
          reportsDeleted: 0
        };
      }

      const reports = this.db
        .prepare("delete from reports where session_id = ?")
        .run(sessionId);
      const findings = this.db
        .prepare("delete from findings where session_id = ?")
        .run(sessionId);
      const events = this.db
        .prepare("delete from events where session_id = ?")
        .run(sessionId);
      this.db.prepare("delete from sessions where id = ?").run(sessionId);

      return {
        sessionId,
        deleted: true,
        eventsDeleted: events.changes,
        findingsDeleted: findings.changes,
        reportsDeleted: reports.changes
      };
    });

    return deleteRows();
  }

  listFindings(sessionId: string): StoredFinding[] {
    const rows = this.db
      .prepare(
        "select * from findings where session_id = ? order by created_at asc, rowid asc"
      )
      .all(sessionId) as Array<{
      id: string;
      session_id: string;
      detector_id: string;
      severity: string;
      created_at: string;
      evidence_json: string;
      recovery_prompt: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      detectorId: row.detector_id,
      severity: row.severity,
      createdAt: row.created_at,
      evidence: JSON.parse(row.evidence_json) as unknown,
      recoveryPrompt: row.recovery_prompt
    }));
  }

  listReports(sessionId: string): StoredReport[] {
    const rows = this.db
      .prepare(
        "select * from reports where session_id = ? order by generated_at asc, rowid asc"
      )
      .all(sessionId) as Array<{
      id: string;
      session_id: string;
      generated_at: string;
      path: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      generatedAt: row.generated_at,
      path: row.path
    }));
  }

  private initialize(): void {
    this.db.exec(`
      create table if not exists sessions (
        id text primary key,
        started_at text not null,
        ended_at text,
        cwd text not null,
        command_json text not null,
        adapter_name text not null,
        status text not null
      );

      create table if not exists events (
        id text primary key,
        session_id text not null,
        type text not null,
        source text not null,
        occurred_at text not null,
        payload_json text not null,
        command_hash text,
        output_signature text,
        file_path_hash text
      );

      create table if not exists findings (
        id text primary key,
        session_id text not null,
        detector_id text not null,
        severity text not null,
        created_at text not null,
        evidence_json text not null,
        recovery_prompt text
      );

      create table if not exists reports (
        id text primary key,
        session_id text not null,
        generated_at text not null,
        path text not null
      );

      create index if not exists events_session_type_idx on events (session_id, type);
      create index if not exists events_command_hash_idx on events (command_hash);
      create index if not exists events_output_signature_idx on events (output_signature);
      create index if not exists events_file_path_hash_idx on events (file_path_hash);
      create index if not exists findings_session_idx on findings (session_id);
      create index if not exists reports_session_idx on reports (session_id);
    `);
  }

  private insertFindingPayload(
    sessionId: string,
    createdAt: string,
    payload: DetectorFindingPayload
  ): void {
    this.db
      .prepare(
        `insert or ignore into findings
          (id, session_id, detector_id, severity, created_at, evidence_json, recovery_prompt)
         values (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        payload.findingId,
        sessionId,
        payload.detectorId,
        payload.severity,
        createdAt,
        JSON.stringify(payload.evidenceEventIds),
        payload.recoveryPrompt ?? null
      );
  }
}

function extractIndexes(event: OnPathEvent): {
  commandHash: string | null;
  outputSignature: string | null;
  filePathHash: string | null;
} {
  if (event.type === "command.started") {
    return {
      commandHash: event.payload.commandHash,
      outputSignature: null,
      filePathHash: null
    };
  }
  if (event.type === "command.ended") {
    return {
      commandHash: event.payload.commandHash,
      outputSignature: event.payload.outputSignature ?? null,
      filePathHash: null
    };
  }
  if (event.type === "terminal.output") {
    return {
      commandHash: null,
      outputSignature: event.payload.outputSignature ?? null,
      filePathHash: null
    };
  }
  if (event.type === "file.changed") {
    return {
      commandHash: null,
      outputSignature: null,
      filePathHash: event.payload.filePathHash
    };
  }
  if (event.type === "detector.finding") {
    return {
      commandHash: event.payload.commandHash ?? null,
      outputSignature: event.payload.outputSignature ?? null,
      filePathHash: event.payload.filePathHash ?? null
    };
  }
  return {
    commandHash: null,
    outputSignature: null,
    filePathHash: null
  };
}

function rowToEvent(row: EventRow): OnPathEvent {
  return validateEvent({
    id: row.id,
    sessionId: row.session_id,
    type: row.type,
    source: row.source,
    occurredAt: row.occurred_at,
    version: 1,
    payload: JSON.parse(row.payload_json) as unknown
  });
}

function runWithSqliteBusyRetry<T>(operation: () => T): T {
  const attempts = 20;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return operation();
    } catch (error) {
      if (!isSqliteBusyError(error) || attempt === attempts - 1) {
        throw error;
      }
      sleepSync(100);
    }
  }
  return operation();
}

function isSqliteBusyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "SQLITE_BUSY"
  );
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
