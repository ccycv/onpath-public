#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { Command, Option } from "commander";

import {
  buildOrganizationAnalytics,
  renderOrganizationAnalytics
} from "@onpath/analytics";
import {
  type CloudTransport,
  createCloudClient,
  createDisabledCloudClient,
  safeCloudResultJson
} from "@onpath/cloud-client";
import {
  type OnPathEvent,
  hashJson,
  hashString,
  redactPath
} from "@onpath/core";
import {
  type DaemonMode,
  type DaemonRunConfig,
  type RunMode as DaemonRunMode,
  getDaemonStatus,
  runLocalSession,
  runSessionViaDaemon,
  serveDaemon,
  startDaemonDetached,
  stopDaemon
} from "@onpath/daemon";
import {
  EventStore,
  type SessionRecord,
  type StoredFinding
} from "@onpath/event-store";
import { buildIdeSnapshot, renderIdeSnapshot } from "@onpath/ide-extension";
import {
  type LicenseStatus,
  defaultLicenseTokenPath,
  readStoredLicenseToken,
  readLicenseStatus,
  storeLicenseToken
} from "@onpath/license-client";
import {
  type OnPathPolicy,
  type PolicyAction,
  validatePolicy
} from "@onpath/policy-engine";
import { generateMarkdownReport, renderMarkdownReport } from "@onpath/reporter";
import {
  buildSupportBundlePayload,
  buildSyncPayloadsFromEvents,
  createSyncCompletedEvent,
  createSyncQueuedEvent,
  enqueueSyncPayloads,
  flushSyncQueue,
  readSyncQueue,
  renderSyncPreview
} from "@onpath/sync-client";

export type RunMode = DaemonRunMode;

export type RunConfig = DaemonRunConfig & {
  daemon?: DaemonMode;
};

export type OnPathIo = {
  stdout: Pick<NodeJS.WriteStream, "write">;
  stderr: Pick<NodeJS.WriteStream, "write">;
  clipboardWriter?: (text: string) => ClipboardWriteResult;
  stdin?: {
    isTTY?: boolean;
    setRawMode?: (mode: boolean) => void;
    resume?: () => void;
    pause?: () => void;
    once: (
      event: "data",
      listener: (chunk: Buffer | string) => void
    ) => unknown;
  };
};

export type ClipboardWriteResult = {
  ok: boolean;
  tool?: string;
  message?: string;
};

export type LicenseCommandOptions = {
  token?: string;
  store?: string;
  json?: boolean;
};

export type LocalCommandOptions = {
  cwd?: string;
  json?: boolean;
};

export type DaemonCommandOptions = LocalCommandOptions & {
  foreground?: boolean;
};

export type StatusCommandOptions = LocalCommandOptions & {
  db?: string;
  active?: boolean;
};

export type ReportCommandOptions = StatusCommandOptions & {
  session?: string;
  output?: string;
  redactPaths?: boolean;
  includeRawLocalData?: boolean;
};

export type RecoveryCommandAction = "show" | "copy" | "write";

export type RecoveryCommandOptions = StatusCommandOptions & {
  action: RecoveryCommandAction;
  session?: string;
  finding?: string;
  latest?: boolean;
  output?: string;
  clipboardWriter?: (text: string) => ClipboardWriteResult;
};

export type ConfigCommandOptions = LocalCommandOptions & {
  path?: string;
  force?: boolean;
};

export type DataCommandOptions = StatusCommandOptions & {
  session?: string;
  output?: string;
  limit?: number;
};

export type SyncCommandOptions = {
  db?: string;
  session?: string;
  queue?: string;
  connection?: string;
  origin?: string;
  org?: string;
  workspace?: string;
  token?: string;
  store?: string;
  dryRun?: boolean;
  maxBatchSize?: number;
  transport?: CloudTransport;
  json?: boolean;
};

type DashboardUploadConnectionOptions = {
  connection?: string;
  origin?: string;
  org?: string;
  workspace?: string;
  token?: string;
  store?: string;
};

export type DashboardConnectCommandOptions = {
  org?: string;
  workspace?: string;
  origin?: string;
  token?: string;
  store?: string;
  connection?: string;
  json?: boolean;
};

export type DashboardPolicyPullCommandOptions =
  DashboardUploadConnectionOptions & {
    cwd?: string;
    output?: string;
    fetch?: typeof fetch;
    json?: boolean;
  };

export type DashboardPolicyStatusCommandOptions = LocalCommandOptions & {
  policy?: string;
};

export type DashboardSessionHashCommandOptions = {
  token?: string;
  subject?: string;
  org?: string;
  workspace?: string;
  role?: string;
  json?: boolean;
};

export type McpInstallTool = "codex" | "claude" | "cursor";

export type McpInstallCommandOptions = {
  tool: McpInstallTool;
  workspace?: string;
  name?: string;
  scope?: string;
  toolBin?: string;
  force?: boolean;
  print?: boolean;
  json?: boolean;
};

export type McpUninstallCommandOptions = {
  tool: McpInstallTool;
  workspace?: string;
  name?: string;
  scope?: string;
  toolBin?: string;
  print?: boolean;
  json?: boolean;
};

type DoctorToolBinary = {
  command: string;
  found: boolean;
  path?: string;
  message: string;
};

type OnPathConfigFile = {
  schemaVersion: 1;
  threshold: number;
  mode: RunMode;
  fileWatch: boolean;
  redactPaths: boolean;
  timeBudget?: string;
};

const DEFAULT_CONFIG_FILE = "onpath.config.json";
const DEFAULT_TEAM_POLICY_FILE = "team-policy.json";
const DEFAULT_TEAM_POLICY_ENROLLMENT_FILE = "team-policy.enrollment.json";
const DELETED_SESSIONS_FILE = "deleted-sessions.json";
const DEFAULT_DASHBOARD_ORIGIN = "https://api.onpath.run";
const require = createRequire(import.meta.url);
const inProcessDaemonServers = new Map<string, Promise<void>>();

type DashboardConnectionRecord = {
  schemaVersion: 1;
  origin: string;
  orgId: string;
  workspaceId: string;
  tokenPath: string;
  tokenHash: string;
  connectedAt: string;
  remoteContacted: false;
};

type TeamPolicyEnrollmentRecord = {
  schemaVersion: 1;
  source: "hosted-dashboard";
  origin: string;
  orgId: string;
  workspaceId: string;
  policyPath: string;
  policyHash: string;
  ruleCount: number;
  pulledAt: string;
  tokenHash: string;
  remoteContacted: true;
};

type LocalTeamPolicyStatus = {
  schemaVersion: 1;
  active: boolean;
  source: "hosted-dashboard" | "local-file" | "missing" | "invalid";
  policyPath: string;
  policyPathHash: string;
  policyHash?: string;
  ruleCount: number;
  pulledAt?: string;
  orgId?: string;
  workspaceId?: string;
  origin?: string;
  enrollmentPath: string;
  enrollmentPathHash: string;
  remoteContacted: false;
  message: string;
};

type DashboardSessionRole = "owner" | "admin" | "member" | "viewer" | "support";

export type CloudCommandOptions = {
  store?: string;
  json?: boolean;
};

export type SupportUploadCommandOptions = DashboardUploadConnectionOptions & {
  bundle?: string;
  session?: string;
  reason?: string;
  dryRun?: boolean;
  transport?: CloudTransport;
  json?: boolean;
};

export type IdeCommandOptions = {
  db?: string;
  session?: string;
  reportText?: boolean;
  localReportPath?: boolean;
  json?: boolean;
};

export type AnalyticsCommandOptions = {
  queue?: string;
  privacyThreshold?: number;
  retentionDays?: number;
  deleteSession?: string[];
  deletedSessions?: string;
  json?: boolean;
};

export type SupportBundleCommandOptions = StatusCommandOptions & {
  output?: string;
  limit?: number;
  redacted?: boolean;
};

export function createProgram(): Command {
  const program = new Command();
  program
    .name("onpath")
    .version(readCliPackageVersion())
    .description("Local safety and progress monitor for AI coding agents.");

  const run = program
    .command("run")
    .description("Run an agent or command under monitoring.")
    .allowUnknownOption(false)
    .allowExcessArguments(true)
    .option(
      "--threshold <n>",
      "attempts before repeated command/failure warning",
      parseThreshold,
      4
    )
    .option(
      "--time-budget <duration>",
      "warn after elapsed budget, such as 10m or 30s"
    )
    .option(
      "--watch-interval <duration>",
      "run live detector passes on a cadence, such as 1s or 250ms"
    )
    .addOption(
      new Option("--mode <mode>", "intervention behavior")
        .choices(["warn", "pause", "block"])
        .default("warn")
    )
    .option("--report <path>", "Markdown report destination")
    .option(
      "--cwd <path>",
      "working directory for child process",
      process.cwd()
    )
    .option("--agent <name>", "adapter hint")
    .addOption(
      new Option("--daemon <mode>", "daemon usage")
        .choices(["auto", "require", "off"])
        .default("auto")
    )
    .option("--no-file-watch", "disable file watcher")
    .option(
      "--no-redact-paths",
      "include raw local file paths in local reports"
    )
    .option(
      "--include-raw-local-data",
      "include command text, failure excerpts, and recovery prompts in local reports"
    )
    .option("--policy <path>", "project policy JSON file")
    .option("--user-policy <path>", "user policy JSON file")
    .option(
      "--team-policy <path>",
      "explicitly enrolled local team policy JSON file"
    )
    .option("--bypass-reason <text>", "reason recorded for bypass policies")
    .option(
      "--no-interactive",
      "disable pause prompts and continue non-interactively"
    )
    .option("--quiet", "suppress wrapped command output")
    .option("--json", "emit machine-readable findings")
    .argument("[command...]", "command to run after --")
    .action(async (command: string[], options: Record<string, unknown>) => {
      const config = resolveRunConfig(command, options);
      config.policyCliAction =
        run.getOptionValueSource("mode") === "cli" ? config.mode : undefined;
      const exitCode = await runOnPathSession(config);
      process.exitCode = exitCode ?? 1;
    });

  program
    .command("status")
    .description("Show local OnPath status for the current project.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--active", "include active running session and intervention state")
    .option("--json", "emit machine-readable status")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runStatusCommand(resolveStatusOptions(options));
    });

  program
    .command("report")
    .description("Print or write a local OnPath session report.")
    .argument("[session-id]", "session id to render")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--output <path>", "write Markdown report to path")
    .option(
      "--no-redact-paths",
      "include raw local file paths in local reports"
    )
    .option(
      "--include-raw-local-data",
      "include command text, failure excerpts, and recovery prompts in the local report"
    )
    .option("--json", "emit machine-readable result")
    .action(
      async (session: string | undefined, options: Record<string, unknown>) => {
        process.exitCode = await runReportCommand(
          resolveReportOptions(session, options)
        );
      }
    );

  const recovery = program
    .command("recovery")
    .description("Show, copy, or write local recovery prompts.");

  recovery
    .command("show")
    .description("Print a local recovery prompt from a stored finding.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--session <id>", "session id to inspect")
    .option("--finding <id>", "finding id to inspect")
    .option("--latest", "use the latest session with a recovery prompt")
    .option("--json", "emit machine-readable result")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runRecoveryCommand(
        resolveRecoveryOptions("show", options)
      );
    });

  recovery
    .command("copy")
    .description("Copy a local recovery prompt to the clipboard.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--session <id>", "session id to inspect")
    .option("--finding <id>", "finding id to inspect")
    .option("--latest", "use the latest session with a recovery prompt")
    .option("--json", "emit machine-readable result")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runRecoveryCommand(
        resolveRecoveryOptions("copy", options)
      );
    });

  recovery
    .command("write")
    .description("Write a local recovery prompt to a file.")
    .requiredOption("--output <path>", "write recovery prompt to path")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--session <id>", "session id to inspect")
    .option("--finding <id>", "finding id to inspect")
    .option("--latest", "use the latest session with a recovery prompt")
    .option("--json", "emit machine-readable result")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runRecoveryCommand(
        resolveRecoveryOptions("write", options)
      );
    });

  const data = program
    .command("data")
    .description("Inspect, export, and delete local OnPath session data.");

  data
    .command("list")
    .description("List local OnPath sessions.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--limit <n>", "maximum sessions to list", parseThreshold, 20)
    .option("--json", "emit machine-readable session list")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDataListCommand(resolveDataOptions(options));
    });

  data
    .command("export")
    .description("Export one local session with strict redaction defaults.")
    .requiredOption("--session <id>", "session id to export")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--output <path>", "write redacted JSON export to path")
    .option("--json", "emit machine-readable export")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDataExportCommand(resolveDataOptions(options));
    });

  data
    .command("delete")
    .description("Delete one local session from OnPath data.")
    .requiredOption("--session <id>", "session id to delete")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--json", "emit machine-readable deletion result")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDataDeleteCommand(resolveDataOptions(options));
    });

  const config = program
    .command("config")
    .description("Manage local OnPath project configuration.");

  config
    .command("init")
    .description("Create a local OnPath project config.")
    .option("--cwd <path>", "project directory", process.cwd())
    .option("--path <path>", "config file path")
    .option("--force", "overwrite an existing config")
    .option("--json", "emit machine-readable result")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runConfigInitCommand(resolveConfigOptions(options));
    });

  config
    .command("print")
    .description("Print resolved local OnPath configuration.")
    .option("--cwd <path>", "project directory", process.cwd())
    .option("--path <path>", "config file path")
    .option("--json", "emit machine-readable config")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runConfigPrintCommand(resolveConfigOptions(options));
    });

  const daemon = program
    .command("daemon")
    .description("Manage the project-scoped local OnPath daemon.");

  daemon
    .command("start")
    .description("Start the project-scoped local OnPath daemon.")
    .option("--cwd <path>", "project directory", process.cwd())
    .option("--foreground", "run the daemon in the foreground")
    .option("--json", "emit machine-readable daemon state")
    .action(async (options: Record<string, unknown>) => {
      process.exitCode = await runDaemonStartCommand(
        resolveDaemonOptions(options)
      );
    });

  daemon
    .command("status")
    .description("Show project-scoped local OnPath daemon status.")
    .option("--cwd <path>", "project directory", process.cwd())
    .option("--json", "emit machine-readable daemon state")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDaemonStatusCommand(resolveLocalOptions(options));
    });

  daemon
    .command("stop")
    .description("Stop the project-scoped local OnPath daemon.")
    .option("--cwd <path>", "project directory", process.cwd())
    .option("--json", "emit machine-readable daemon state")
    .action(async (options: Record<string, unknown>) => {
      process.exitCode = await runDaemonStopCommand(
        resolveLocalOptions(options)
      );
    });

  program
    .command("doctor")
    .description("Check local OnPath source-build readiness.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--json", "emit machine-readable diagnostics")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDoctorCommand(resolveLocalOptions(options));
    });

  program
    .command("install")
    .description("Install OnPath MCP into a local AI tool.")
    .argument("<tool>", "tool to configure: codex, claude, or cursor")
    .option(
      "--workspace <path>",
      "project or parent directory to discover",
      process.cwd()
    )
    .option("--name <name>", "MCP server name", "onpath")
    .option("--scope <scope>", "tool config scope when supported")
    .option("--tool-bin <path>", "tool executable path")
    .option("--force", "replace an existing MCP entry when supported")
    .option("--print", "print the install action without changing config")
    .option("--json", "emit machine-readable install result")
    .action((tool: string, options: Record<string, unknown>) => {
      process.exitCode = runInstallCommand(
        resolveMcpInstallOptions(tool, options)
      );
    });

  program
    .command("uninstall")
    .description("Remove OnPath MCP from a local AI tool.")
    .argument("<tool>", "tool to configure: codex, claude, or cursor")
    .option(
      "--workspace <path>",
      "project or parent directory to update",
      process.cwd()
    )
    .option("--name <name>", "MCP server name", "onpath")
    .option("--scope <scope>", "tool config scope when supported")
    .option("--tool-bin <path>", "tool executable path")
    .option("--print", "print the uninstall action without changing config")
    .option("--json", "emit machine-readable uninstall result")
    .action((tool: string, options: Record<string, unknown>) => {
      process.exitCode = runUninstallCommand(
        resolveMcpUninstallOptions(tool, options)
      );
    });

  const mcp = program
    .command("mcp")
    .description("Install OnPath MCP into local AI tools.");

  mcp
    .command("install")
    .description("Configure one local AI tool to read OnPath data.")
    .argument("<tool>", "tool to configure: codex, claude, or cursor")
    .option(
      "--workspace <path>",
      "project or parent directory to discover",
      process.cwd()
    )
    .option("--name <name>", "MCP server name", "onpath")
    .option("--scope <scope>", "tool config scope when supported")
    .option("--tool-bin <path>", "tool executable path")
    .option("--force", "replace an existing MCP entry when supported")
    .option("--print", "print the install action without changing config")
    .option("--json", "emit machine-readable install result")
    .action((tool: string, options: Record<string, unknown>) => {
      process.exitCode = runMcpInstallCommand(
        resolveMcpInstallOptions(tool, options)
      );
    });

  mcp
    .command("uninstall")
    .description("Remove OnPath MCP from one local AI tool.")
    .argument("<tool>", "tool to configure: codex, claude, or cursor")
    .option(
      "--workspace <path>",
      "project or parent directory to update",
      process.cwd()
    )
    .option("--name <name>", "MCP server name", "onpath")
    .option("--scope <scope>", "tool config scope when supported")
    .option("--tool-bin <path>", "tool executable path")
    .option("--print", "print the uninstall action without changing config")
    .option("--json", "emit machine-readable uninstall result")
    .action((tool: string, options: Record<string, unknown>) => {
      process.exitCode = runMcpUninstallCommand(
        resolveMcpUninstallOptions(tool, options)
      );
    });

  const license = program
    .command("license")
    .description("Manage local official distribution license token metadata.");

  license
    .command("login")
    .description("Store an official distribution token locally.")
    .requiredOption("--token <token>", "token value to store")
    .option("--store <path>", "token store file path")
    .option("--json", "emit machine-readable status")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runLicenseLoginCommand(resolveLicenseOptions(options));
    });

  license
    .command("status")
    .description(
      "Show local license token status without contacting a service."
    )
    .option("--store <path>", "token store file path")
    .option("--json", "emit machine-readable status")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runLicenseStatusCommand(
        resolveLicenseOptions(options)
      );
    });

  const dashboard = program
    .command("dashboard")
    .description(
      "Connect local redacted sync payloads to a dashboard workspace."
    );

  dashboard
    .command("connect")
    .description(
      "Store explicit dashboard connection metadata for future uploads."
    )
    .requiredOption("--org <id>", "dashboard organization id")
    .requiredOption("--workspace <id>", "dashboard workspace id")
    .option("--origin <url>", "dashboard API origin", DEFAULT_DASHBOARD_ORIGIN)
    .option("--token <token>", "dashboard/cloud token to store locally")
    .option("--store <path>", "token store file path")
    .option("--connection <path>", "dashboard connection file path")
    .option("--json", "emit machine-readable status")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDashboardConnectCommand(
        resolveDashboardConnectOptions(options)
      );
    });

  const dashboardPolicy = dashboard
    .command("policy")
    .description("Sync hosted workspace policy into local enforcement files.");

  dashboardPolicy
    .command("pull")
    .description(
      "Fetch hosted workspace policy and save it as the local team policy."
    )
    .option("--cwd <path>", "project directory to enroll", process.cwd())
    .option("--output <path>", "team policy output path")
    .option("--connection <path>", "dashboard connection file path")
    .option("--origin <url>", "dashboard API origin")
    .option("--org <id>", "dashboard organization id")
    .option("--workspace <id>", "dashboard workspace id")
    .option("--token <token>", "dashboard/cloud token for this request")
    .option("--store <path>", "token store file path")
    .option("--json", "emit machine-readable status")
    .action(async (options: Record<string, unknown>) => {
      process.exitCode = await runDashboardPolicyPullCommand(
        resolveDashboardPolicyPullOptions(options)
      );
    });

  dashboardPolicy
    .command("status")
    .description("Show local hosted-policy enrollment and enforcement status.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--policy <path>", "team policy file path")
    .option("--json", "emit machine-readable status")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDashboardPolicyStatusCommand(
        resolveDashboardPolicyStatusOptions(options)
      );
    });

  dashboard
    .command("session-hash")
    .description(
      "Hash a dashboard bearer token for a production session manifest."
    )
    .requiredOption("--token <token>", "dashboard bearer token to hash")
    .requiredOption("--subject <id>", "dashboard subject/user id")
    .requiredOption("--org <id>", "dashboard organization id")
    .requiredOption("--workspace <id>", "dashboard workspace id")
    .addOption(
      new Option("--role <role>", "dashboard role")
        .choices(["owner", "admin", "member", "viewer", "support"])
        .default("viewer")
    )
    .option("--json", "emit manifest-entry JSON")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runDashboardSessionHashCommand(
        resolveDashboardSessionHashOptions(options)
      );
    });

  const sync = program
    .command("sync")
    .description(
      "Inspect and queue explicitly selected dashboard sync payloads."
    );

  sync
    .command("preview")
    .description(
      "Preview the exact redacted sync payloads for a local session."
    )
    .requiredOption("--db <path>", "local OnPath events SQLite database")
    .requiredOption("--session <id>", "session id to preview")
    .option("--json", "emit machine-readable payloads")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runSyncPreviewCommand(resolveSyncOptions(options));
    });

  sync
    .command("enqueue")
    .description("Queue redacted sync payloads locally without uploading.")
    .requiredOption("--db <path>", "local OnPath events SQLite database")
    .requiredOption("--session <id>", "session id to enqueue")
    .requiredOption("--queue <path>", "local sync queue file or directory")
    .option("--json", "emit machine-readable queue result")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runSyncEnqueueCommand(resolveSyncOptions(options));
    });

  sync
    .command("upload")
    .description(
      "Explicitly upload redacted sync payloads to a connected dashboard."
    )
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--session <id>", "session id to upload")
    .option("--queue <path>", "local sync queue file or directory to flush")
    .option("--connection <path>", "dashboard connection file path")
    .option("--origin <url>", "dashboard API origin")
    .option("--org <id>", "dashboard organization id")
    .option("--workspace <id>", "dashboard workspace id")
    .option("--token <token>", "dashboard/cloud token for this upload")
    .option("--store <path>", "token store file path")
    .option("--dry-run", "validate and print upload payloads without network")
    .option(
      "--max-batch-size <n>",
      "maximum queued payloads to upload",
      parseThreshold
    )
    .option("--json", "emit machine-readable upload result")
    .action(async (options: Record<string, unknown>) => {
      process.exitCode = await runSyncUploadCommand(
        resolveSyncOptions(options)
      );
    });

  const cloud = program
    .command("cloud")
    .description(
      "Inspect local Cloud API readiness without contacting a service."
    );

  cloud
    .command("status")
    .description("Show disabled/offline Cloud API status for source builds.")
    .option("--store <path>", "local token store file path")
    .option("--json", "emit machine-readable status")
    .action(async (options: Record<string, unknown>) => {
      process.exitCode = await runCloudStatusCommand(
        resolveCloudOptions(options)
      );
    });

  const ide = program
    .command("ide")
    .description("Read local OnPath data for IDE integrations.");

  ide
    .command("snapshot")
    .description("Build a read-only IDE snapshot from local session data.")
    .requiredOption("--db <path>", "local OnPath events SQLite database")
    .requiredOption("--session <id>", "session id to read")
    .option("--report-text", "include local report Markdown text")
    .option("--local-report-path", "include local report file paths")
    .option("--json", "emit machine-readable snapshot")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runIdeSnapshotCommand(resolveIdeOptions(options));
    });

  const analytics = program
    .command("analytics")
    .description("Aggregate local redacted sync payloads.");

  analytics
    .command("summarize")
    .description("Summarize a local sync queue with privacy thresholds.")
    .requiredOption("--queue <path>", "local sync queue file or directory")
    .option(
      "--privacy-threshold <n>",
      "minimum sample size before metrics are unsuppressed",
      parseThreshold,
      3
    )
    .option(
      "--retention-days <n>",
      "exclude payloads older than this many days",
      parseThreshold
    )
    .option("--delete-session <id...>", "exclude deleted session IDs")
    .option(
      "--deleted-sessions <path>",
      "read deleted session IDs from a local OnPath tombstone file"
    )
    .option("--json", "emit machine-readable analytics")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runAnalyticsSummaryCommand(
        resolveAnalyticsOptions(options)
      );
    });

  const support = program
    .command("support")
    .description("Collect redacted local diagnostics for support.");

  support
    .command("bundle")
    .description("Write a redacted OnPath support diagnostics bundle.")
    .option("--cwd <path>", "project directory to inspect", process.cwd())
    .option("--db <path>", "local OnPath events SQLite database")
    .option("--output <path>", "write bundle JSON to path")
    .option(
      "--limit <n>",
      "maximum recent sessions to summarize",
      parseThreshold,
      5
    )
    .option("--redacted", "enforce strict support-bundle redaction", true)
    .option("--json", "emit machine-readable bundle metadata")
    .action((options: Record<string, unknown>) => {
      process.exitCode = runSupportBundleCommand(
        resolveSupportBundleOptions(options)
      );
    });

  support
    .command("upload")
    .description(
      "Explicitly upload support-bundle consent metadata for a redacted bundle."
    )
    .requiredOption("--bundle <path>", "strict-redacted support bundle JSON")
    .requiredOption("--session <id>", "session id the support request concerns")
    .requiredOption("--reason <text>", "support upload consent reason")
    .option("--connection <path>", "dashboard connection file path")
    .option("--origin <url>", "dashboard API origin")
    .option("--org <id>", "dashboard organization id")
    .option("--workspace <id>", "dashboard workspace id")
    .option("--token <token>", "dashboard/cloud token for this upload")
    .option("--store <path>", "token store file path")
    .option("--dry-run", "validate support upload without network")
    .option("--json", "emit machine-readable upload result")
    .action(async (options: Record<string, unknown>) => {
      process.exitCode = await runSupportUploadCommand(
        resolveSupportUploadOptions(options)
      );
    });

  return program;
}

export function resolveRunConfig(
  command: string[],
  options: Record<string, unknown>
): RunConfig {
  if (command.length === 0) {
    throw new Error("Missing command. Use `onpath run -- <command>`.");
  }

  const cwd = path.resolve(
    typeof options.cwd === "string" ? options.cwd : process.cwd()
  );
  const defaultTeamPolicy = defaultTeamPolicyPath(cwd);
  const teamPolicyPath =
    typeof options.teamPolicy === "string"
      ? path.resolve(String(options.teamPolicy))
      : existsSync(defaultTeamPolicy)
        ? defaultTeamPolicy
        : undefined;

  return {
    command,
    threshold: Number(options.threshold ?? 4),
    timeBudgetMs:
      typeof options.timeBudget === "string"
        ? parseDuration(options.timeBudget)
        : undefined,
    watchIntervalMs:
      typeof options.watchInterval === "string"
        ? parseDuration(options.watchInterval)
        : undefined,
    mode: (options.mode ?? "warn") as RunMode,
    reportPath: typeof options.report === "string" ? options.report : undefined,
    cwd,
    agentName: typeof options.agent === "string" ? options.agent : undefined,
    daemon: parseDaemonMode(options.daemon),
    fileWatch: options.fileWatch !== false,
    redactPaths: options.redactPaths !== false,
    includeRawLocalData: options.includeRawLocalData === true,
    noInteractive: options.interactive === false,
    quiet: options.quiet === true,
    json: options.json === true,
    policyPath:
      typeof options.policy === "string"
        ? path.resolve(String(options.policy))
        : undefined,
    userPolicyPath:
      typeof options.userPolicy === "string"
        ? path.resolve(String(options.userPolicy))
        : undefined,
    teamPolicyPath,
    bypassReason:
      typeof options.bypassReason === "string"
        ? options.bypassReason
        : undefined
  };
}

export async function runOnPathSession(
  config: RunConfig,
  io: OnPathIo = process
): Promise<number | null> {
  const daemonMode = config.daemon ?? "auto";
  if (daemonMode !== "off") {
    try {
      return await runSessionViaDaemon(config, io);
    } catch (error) {
      if (daemonMode === "require") {
        io.stderr.write(`OnPath daemon unavailable: ${String(error)}\n`);
        return 2;
      }
    }
  }
  return await runLocalSession(config, io, { source: "cli", startedBy: "run" });
}

export function runLicenseLoginCommand(
  options: LicenseCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.token) {
    io.stderr.write("Missing --token.\n");
    return 2;
  }

  const status = storeLicenseToken({
    token: options.token,
    tokenPath: options.store
  });
  writeLicenseStatus(status, options.json === true, io);
  return status.state === "present" ? 0 : 2;
}

export function runLicenseStatusCommand(
  options: LicenseCommandOptions,
  io: OnPathIo = process
): number {
  const status = readLicenseStatus(options.store);
  writeLicenseStatus(status, options.json === true, io);
  return status.state === "invalid" ? 2 : 0;
}

export function runStatusCommand(
  options: StatusCommandOptions,
  io: OnPathIo = process
): number {
  const cwd = resolveCwd(options.cwd);
  const dataDir = path.join(cwd, ".onpath");
  const databasePath = options.db
    ? path.resolve(options.db)
    : path.join(dataDir, "events.sqlite");
  const daemonState = getDaemonStatus(cwd);
  const database = readDatabaseStatus(databasePath);
  const policy = readLocalTeamPolicyStatus(cwd);
  const status = {
    sourceBuild: true,
    remoteContacted: false,
    localMonitoringRequiresDaemon: false,
    cwd,
    dataDir,
    databasePath,
    databaseExists: existsSync(databasePath),
    daemon: daemonState,
    sessions: database.sessions,
    findings: database.findings,
    latestSession: database.latestSession,
    policy,
    active: options.active ? readActiveSessionStatus(databasePath) : undefined
  };

  if (options.json) {
    io.stdout.write(`${JSON.stringify(status)}\n`);
    return 0;
  }

  io.stdout.write(
    [
      "OnPath local status",
      `CWD: ${cwd}`,
      `Data directory: ${dataDir}`,
      `Database: ${status.databaseExists ? databasePath : "missing"}`,
      `Daemon: ${status.daemon.state}`,
      "Local monitoring requires daemon: no",
      "Remote contacted: no",
      `Sessions: ${status.sessions.total}`,
      `Running sessions: ${status.sessions.running}`,
      `Findings: ${status.findings.total}`,
      `Team policy: ${policy.active ? `${policy.ruleCount} rules (${policy.source})` : policy.source}`,
      policy.active ? `Policy hash: ${policy.policyHash}` : undefined,
      options.active
        ? `Active sessions: ${status.active?.sessions.length ?? 0}`
        : undefined,
      status.latestSession
        ? `Latest session: ${status.latestSession.id} (${status.latestSession.status})`
        : "Latest session: none",
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
  return 0;
}

export async function runReportCommand(
  options: ReportCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const cwd = resolveCwd(options.cwd);
  const dataDir = path.join(cwd, ".onpath");
  const databasePath = options.db
    ? path.resolve(options.db)
    : path.join(dataDir, "events.sqlite");

  if (!existsSync(databasePath)) {
    io.stderr.write(`No OnPath database found at ${databasePath}.\n`);
    return 2;
  }

  const store = new EventStore({ databasePath });
  try {
    const sessionId = options.session ?? latestSessionId(store);
    if (!sessionId) {
      io.stderr.write(`No sessions found in ${databasePath}.\n`);
      return 2;
    }

    const session = store.getSession(sessionId);
    if (!session) {
      io.stderr.write(`No session found for ${sessionId}.\n`);
      return 2;
    }

    const events = store.listEvents(sessionId);
    const findings = events
      .filter(
        (event): event is Extract<OnPathEvent, { type: "detector.finding" }> =>
          event.type === "detector.finding"
      )
      .map((event) => event.payload);
    const ended = events.find((event) => event.type === "session.ended");
    const reportPath =
      options.output ??
      path.join(path.dirname(databasePath), "reports", `${sessionId}.md`);

    if (options.output) {
      const report = await generateMarkdownReport({
        sessionId,
        cwd: session.cwd,
        command: session.command,
        events,
        findings,
        reportPath,
        startedAt: session.startedAt,
        endedAt: session.endedAt ?? new Date().toISOString(),
        exitCode:
          ended?.type === "session.ended" ? ended.payload.exitCode : null,
        redactPaths: options.redactPaths !== false,
        includeRawLocalData: options.includeRawLocalData === true
      });
      store.appendEvent(report.event);

      if (options.json) {
        io.stdout.write(
          `${JSON.stringify({
            sessionId,
            reportPathHash: redactPath(report.path),
            reportPath:
              options.redactPaths === false || options.includeRawLocalData
                ? report.path
                : undefined,
            written: true,
            remoteContacted: false
          })}\n`
        );
        return 0;
      }

      io.stdout.write(
        [
          `Report written for session ${sessionId}.`,
          options.redactPaths === false || options.includeRawLocalData
            ? `Path: ${report.path}`
            : `Path hash: ${redactPath(report.path)}`,
          "Remote contacted: no",
          ""
        ].join("\n")
      );
      return 0;
    }

    const markdown = renderMarkdownReport({
      sessionId,
      cwd: session.cwd,
      command: session.command,
      events,
      findings,
      reportPath,
      startedAt: session.startedAt,
      endedAt: session.endedAt ?? new Date().toISOString(),
      exitCode: ended?.type === "session.ended" ? ended.payload.exitCode : null,
      redactPaths: options.redactPaths !== false,
      includeRawLocalData: options.includeRawLocalData === true
    });

    if (options.json) {
      io.stdout.write(
        `${JSON.stringify({
          sessionId,
          reportPathHash: redactPath(reportPath),
          reportPath:
            options.redactPaths === false || options.includeRawLocalData
              ? reportPath
              : undefined,
          written: false,
          remoteContacted: false,
          markdown
        })}\n`
      );
      return 0;
    }

    io.stdout.write(markdown);
    return 0;
  } finally {
    store.close();
  }
}

export function runRecoveryCommand(
  options: RecoveryCommandOptions,
  io: OnPathIo = process
): number {
  const resolved = resolveLocalDatabase(options);
  if (!existsSync(resolved.databasePath)) {
    io.stderr.write(`No OnPath database found at ${resolved.databasePath}.\n`);
    return 2;
  }

  const store = new EventStore({ databasePath: resolved.databasePath });
  try {
    const target = selectRecoveryPrompt(store, options);
    if (!target.ok) {
      io.stderr.write(`${target.message}\n`);
      return 2;
    }

    if (options.action === "show") {
      if (options.json) {
        io.stdout.write(`${JSON.stringify(recoveryResultJson(target))}\n`);
        return 0;
      }

      io.stdout.write(renderRecoveryPrompt(target));
      return 0;
    }

    if (options.action === "copy") {
      const copied = (options.clipboardWriter ?? writeClipboard)(target.prompt);
      if (!copied.ok) {
        io.stderr.write(
          [
            "Unable to copy recovery prompt to clipboard.",
            copied.message ? `Reason: ${copied.message}` : undefined,
            "Run `onpath recovery show --latest` to print it instead.",
            ""
          ]
            .filter((line): line is string => Boolean(line))
            .join("\n")
        );
        return 2;
      }

      const result = {
        ...recoveryResultJson(target),
        copied: true,
        clipboardTool: copied.tool
      };
      if (options.json) {
        io.stdout.write(`${JSON.stringify(result)}\n`);
        return 0;
      }

      io.stdout.write(
        [
          `Copied recovery prompt for finding ${target.finding.id}.`,
          `Session: ${target.session.id}`,
          copied.tool ? `Clipboard tool: ${copied.tool}` : undefined,
          "Remote contacted: no",
          ""
        ]
          .filter((line): line is string => Boolean(line))
          .join("\n")
      );
      return 0;
    }

    if (!options.output) {
      io.stderr.write("Missing --output.\n");
      return 2;
    }

    mkdirSync(path.dirname(options.output), { recursive: true });
    writeFileSync(options.output, `${target.prompt}\n`, "utf8");

    const result = {
      ...recoveryResultJson(target),
      written: true,
      output: options.output,
      outputHash: redactPath(options.output)
    };
    if (options.json) {
      io.stdout.write(`${JSON.stringify(result)}\n`);
      return 0;
    }

    io.stdout.write(
      [
        `Recovery prompt written for finding ${target.finding.id}.`,
        `Session: ${target.session.id}`,
        `Path: ${options.output}`,
        "Remote contacted: no",
        ""
      ].join("\n")
    );
    return 0;
  } finally {
    store.close();
  }
}

export function runDataListCommand(
  options: DataCommandOptions,
  io: OnPathIo = process
): number {
  const resolved = resolveLocalDatabase(options);
  if (!existsSync(resolved.databasePath)) {
    io.stderr.write(`No OnPath database found at ${resolved.databasePath}.\n`);
    return 2;
  }

  const store = new EventStore({ databasePath: resolved.databasePath });
  try {
    const sessions = store.listSessions(options.limit ?? 20).map((session) => ({
      id: session.id,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      status: session.status,
      adapterName: session.adapterName,
      cwdHash: redactPath(session.cwd),
      commandHash: hashJson(session.command),
      eventCount: session.eventCount,
      findingCount: session.findingCount,
      reportCount: session.reportCount
    }));
    const result = {
      schemaVersion: 1,
      databasePathHash: redactPath(resolved.databasePath),
      remoteContacted: false,
      rawIncluded: false,
      sessions
    };

    if (options.json) {
      io.stdout.write(`${JSON.stringify(result)}\n`);
      return 0;
    }

    io.stdout.write(
      [
        `OnPath sessions: ${sessions.length}`,
        `Database path hash: ${result.databasePathHash}`,
        "Raw paths included: no",
        ...sessions.map(
          (session) =>
            `${session.id} ${session.status} findings=${session.findingCount} started=${session.startedAt}`
        ),
        ""
      ].join("\n")
    );
    return 0;
  } finally {
    store.close();
  }
}

export function runDataExportCommand(
  options: DataCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.session) {
    io.stderr.write("Missing --session.\n");
    return 2;
  }

  const resolved = resolveLocalDatabase(options);
  if (!existsSync(resolved.databasePath)) {
    io.stderr.write(`No OnPath database found at ${resolved.databasePath}.\n`);
    return 2;
  }

  const store = new EventStore({ databasePath: resolved.databasePath });
  try {
    const session = store.getSession(options.session);
    if (!session) {
      io.stderr.write(`No session found for ${options.session}.\n`);
      return 2;
    }

    const events = store
      .listEvents(options.session)
      .map((event) => redactEventForExport(event));
    const findings = store.listFindings(options.session).map((finding) => ({
      id: finding.id,
      detectorId: finding.detectorId,
      severity: finding.severity,
      createdAt: finding.createdAt,
      evidenceHash: hashJson(finding.evidence),
      recoveryPromptHash: finding.recoveryPrompt
        ? hashString(finding.recoveryPrompt)
        : undefined
    }));
    const reports = store.listReports(options.session).map((report) => ({
      id: report.id,
      generatedAt: report.generatedAt,
      pathHash: redactPath(report.path)
    }));

    const exported = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      databasePathHash: redactPath(resolved.databasePath),
      remoteContacted: false,
      redaction: {
        mode: "strict",
        rawIncluded: false
      },
      session: {
        id: session.id,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        status: session.status,
        adapterName: session.adapterName,
        cwdHash: redactPath(session.cwd),
        commandHash: hashJson(session.command)
      },
      events,
      findings,
      reports
    };
    const rendered = `${JSON.stringify(exported, null, 2)}\n`;

    if (options.output) {
      mkdirSync(path.dirname(options.output), { recursive: true });
      writeFileSync(options.output, rendered, "utf8");
    }

    if (options.json || !options.output) {
      io.stdout.write(rendered);
      return 0;
    }

    io.stdout.write(
      [
        `Exported redacted OnPath session ${options.session}.`,
        `Path: ${options.output}`,
        "Raw included: no",
        "Remote contacted: no",
        ""
      ].join("\n")
    );
    return 0;
  } finally {
    store.close();
  }
}

export function runDataDeleteCommand(
  options: DataCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.session) {
    io.stderr.write("Missing --session.\n");
    return 2;
  }

  const resolved = resolveLocalDatabase(options);
  if (!existsSync(resolved.databasePath)) {
    io.stderr.write(`No OnPath database found at ${resolved.databasePath}.\n`);
    return 2;
  }

  const store = new EventStore({ databasePath: resolved.databasePath });
  try {
    const reports = store.listReports(options.session);
    const deletion = store.deleteSession(options.session);
    const reportFileCandidates = [
      ...reports.map((report) => report.path),
      path.join(resolved.dataDir, "reports", `${options.session}.md`)
    ];
    const reportFilesDeleted = deletion.deleted
      ? [...new Set(reportFileCandidates)].filter((reportPath) =>
          unlinkIfExists(reportPath)
        ).length
      : 0;
    const markerPath = path.join(resolved.dataDir, DELETED_SESSIONS_FILE);
    if (deletion.deleted) {
      writeDeletedSessionMarker(markerPath, options.session);
    }
    const result = {
      ...deletion,
      reportFilesDeleted,
      deletedSessionsPath: markerPath,
      remoteContacted: false
    };

    if (options.json) {
      io.stdout.write(`${JSON.stringify(result)}\n`);
      return deletion.deleted ? 0 : 2;
    }

    io.stdout.write(
      [
        deletion.deleted
          ? `Deleted OnPath session ${options.session}.`
          : `No session found for ${options.session}.`,
        `Database: ${resolved.databasePath}`,
        `Events deleted: ${deletion.eventsDeleted}`,
        `Findings deleted: ${deletion.findingsDeleted}`,
        `Reports deleted: ${deletion.reportsDeleted}`,
        `Report files deleted: ${reportFilesDeleted}`,
        `Deleted sessions marker: ${markerPath}`,
        "Remote contacted: no",
        ""
      ].join("\n")
    );
    return deletion.deleted ? 0 : 2;
  } finally {
    store.close();
  }
}

export function runConfigInitCommand(
  options: ConfigCommandOptions,
  io: OnPathIo = process
): number {
  const configPath = resolveConfigPath(options);
  if (existsSync(configPath) && options.force !== true) {
    io.stderr.write(
      `Config already exists at ${configPath}. Use --force to overwrite.\n`
    );
    return 2;
  }

  mkdirSync(path.dirname(configPath), { recursive: true });
  const config = defaultOnPathConfig();
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

  const result = {
    created: true,
    configPath,
    config
  };

  if (options.json) {
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }

  io.stdout.write(
    [
      `Created OnPath config: ${configPath}`,
      `Threshold: ${config.threshold}`,
      `Mode: ${config.mode}`,
      `File watch: ${config.fileWatch ? "enabled" : "disabled"}`,
      ""
    ].join("\n")
  );
  return 0;
}

export function runConfigPrintCommand(
  options: ConfigCommandOptions,
  io: OnPathIo = process
): number {
  const configPath = resolveConfigPath(options);
  const loaded = loadConfigFile(configPath);
  if (!loaded.ok) {
    io.stderr.write(`${loaded.error}\n`);
    return 2;
  }

  const result = {
    configPath,
    exists: loaded.exists,
    source: loaded.exists ? "file" : "defaults",
    config: loaded.config
  };

  if (options.json) {
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }

  io.stdout.write(
    [
      "Resolved OnPath config",
      `Source: ${result.source}`,
      `Path: ${configPath}`,
      `Threshold: ${result.config.threshold}`,
      result.config.timeBudget
        ? `Time budget: ${result.config.timeBudget}`
        : "Time budget: unset",
      `Mode: ${result.config.mode}`,
      `File watch: ${result.config.fileWatch ? "enabled" : "disabled"}`,
      `Redact paths: ${result.config.redactPaths ? "yes" : "no"}`,
      ""
    ].join("\n")
  );
  return 0;
}

export async function runDaemonStartCommand(
  options: DaemonCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const cwd = resolveCwd(options.cwd);

  if (options.foreground) {
    await serveDaemon({
      cwd,
      onReady: (status) => {
        writeDaemonStatusResult(
          { status, started: true, foreground: true },
          options.json === true,
          io
        );
      }
    });
    return 0;
  }

  try {
    const result = sourceEntrypointNeedsInProcessDaemon()
      ? await startDaemonInProcess(cwd)
      : await startDaemonDetached({
          cwd,
          cliEntrypoint: fileURLToPath(import.meta.url)
        });
    writeDaemonStatusResult(result, options.json === true, io);
    return 0;
  } catch (error) {
    io.stderr.write(`Failed to start OnPath daemon: ${String(error)}\n`);
    return 2;
  }
}

async function startDaemonInProcess(cwd: string): Promise<{
  status: ReturnType<typeof getDaemonStatus>;
  started: boolean;
  foreground: boolean;
}> {
  const existing = getDaemonStatus(cwd);
  if (existing.healthy) {
    return { status: existing, started: false, foreground: false };
  }

  let readyResolve: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    readyResolve = resolve;
  });
  const server = serveDaemon({
    cwd,
    onReady: () => {
      readyResolve?.();
    }
  }).finally(() => {
    inProcessDaemonServers.delete(cwd);
  });
  inProcessDaemonServers.set(cwd, server);
  await ready;
  return { status: getDaemonStatus(cwd), started: true, foreground: false };
}

function sourceEntrypointNeedsInProcessDaemon(): boolean {
  return fileURLToPath(import.meta.url).endsWith(".ts");
}

export function runDaemonStatusCommand(
  options: LocalCommandOptions,
  io: OnPathIo = process
): number {
  const cwd = resolveCwd(options.cwd);
  writeDaemonStatusResult(
    { status: getDaemonStatus(cwd), started: false, foreground: false },
    options.json === true,
    io
  );
  return 0;
}

export async function runDaemonStopCommand(
  options: LocalCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const cwd = resolveCwd(options.cwd);
  const result = await stopDaemon(cwd);

  if (options.json) {
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }

  io.stdout.write(
    [
      result.stopped
        ? "OnPath daemon stopped."
        : "OnPath daemon was not running.",
      `State: ${result.status.state}`,
      `State file: ${result.status.statePath}`,
      "Remote contacted: no",
      ""
    ].join("\n")
  );
  return 0;
}

function writeDaemonStatusResult(
  result: {
    status: ReturnType<typeof getDaemonStatus>;
    started: boolean;
    foreground: boolean;
  },
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }

  io.stdout.write(
    [
      result.started
        ? "OnPath daemon started."
        : result.status.healthy
          ? "OnPath daemon is running."
          : "OnPath daemon is not running.",
      `State: ${result.status.state}`,
      `Mode: ${result.status.mode}`,
      `PID: ${result.status.pid ?? "none"}`,
      `Socket: ${result.status.socketPath}`,
      `Foreground: ${result.foreground ? "yes" : "no"}`,
      `Owns sessions: ${result.status.ownsSessions ? "yes" : "no"}`,
      "Remote contacted: no",
      ""
    ].join("\n")
  );
}

export function runDoctorCommand(
  options: LocalCommandOptions,
  io: OnPathIo = process
): number {
  const cwd = resolveCwd(options.cwd);
  const dataDir = path.join(cwd, ".onpath");
  const mcpEntrypoint = resolveMcpServerEntrypoint();
  const checks = [
    checkNodeVersion(),
    checkDirectory(cwd),
    checkDataDirectoryWritable(dataDir),
    checkSqlite(dataDir),
    checkPtyDependency(),
    checkInteractivePauseSupport(),
    checkClipboardSupport(),
    checkSourceBuildBoundary()
  ];
  const hasFailure = checks.some((check) => check.status === "fail");
  const database = inspectLocalDatabase(cwd, dataDir);
  const daemon = getDaemonStatus(cwd);
  const toolBinaries = {
    codex: findExecutable("codex"),
    claude: findExecutable("claude"),
    cursorAgent: findExecutable("cursor-agent")
  };
  const result = {
    sourceBuild: true,
    runtimeMode: detectRuntimeMode(),
    version: readCliPackageVersion(),
    remoteContacted: false,
    currentOnPathBinary: currentOnPathBinaryPath(),
    cwd,
    dataDir,
    dataDirectory: {
      path: dataDir,
      writable:
        checks.find((check) => check.name === "data-directory")?.status ===
        "pass"
    },
    mcpServer: {
      entrypoint: mcpEntrypoint,
      exists: existsSync(mcpEntrypoint),
      command: [process.execPath, mcpEntrypoint, "--workspace", cwd]
    },
    toolBinaries,
    database,
    daemon,
    ok: !hasFailure,
    checks
  };

  if (options.json) {
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return hasFailure ? 3 : 0;
  }

  io.stdout.write(
    [
      "OnPath doctor",
      `CWD: ${cwd}`,
      `Version: ${result.version}`,
      `Runtime mode: ${result.runtimeMode}`,
      `Binary: ${result.currentOnPathBinary ?? "unknown"}`,
      `MCP server: ${result.mcpServer.entrypoint}`,
      `Database: ${database.exists ? database.path : "missing"}`,
      `Daemon: ${daemon.state} (${daemon.message})`,
      `Remote contacted: no`,
      ...checks.map(
        (check) =>
          `${check.status.toUpperCase()} ${check.name}: ${check.message}`
      ),
      "AI tool binaries:",
      ...Object.entries(toolBinaries).map(
        ([tool, binary]) =>
          `${binary.found ? "PASS" : "WARN"} ${tool}: ${binary.message}`
      ),
      ""
    ].join("\n")
  );
  return hasFailure ? 3 : 0;
}

export function runInstallCommand(
  options: McpInstallCommandOptions,
  io: OnPathIo = process
): number {
  return runMcpInstallCommand(options, io);
}

export function runUninstallCommand(
  options: McpUninstallCommandOptions,
  io: OnPathIo = process
): number {
  return runMcpUninstallCommand(options, io);
}

export function runMcpInstallCommand(
  options: McpInstallCommandOptions,
  io: OnPathIo = process
): number {
  const workspace = path.resolve(options.workspace ?? process.cwd());
  const name = options.name ?? "onpath";
  const mcpEntrypoint = resolveMcpServerEntrypoint();
  const serverCommand = [
    process.execPath,
    mcpEntrypoint,
    "--workspace",
    workspace
  ];
  const plan = buildMcpInstallPlan({
    ...options,
    workspace,
    name,
    serverCommand
  });

  if (options.print) {
    writeMcpInstallResult({ ...plan, installed: false }, options.json, io);
    return 0;
  }

  if (plan.tool === "cursor") {
    installCursorMcp(plan);
    writeMcpInstallResult({ ...plan, installed: true }, options.json, io);
    return 0;
  }

  const toolBinary = findExecutable(plan.toolBin);
  if (!toolBinary.found) {
    io.stderr.write(
      [
        `Unable to find ${plan.tool} executable: ${plan.toolBin}`,
        toolBinary.message,
        "Use --tool-bin <path> to point OnPath at the installed tool.",
        "Use --print to inspect the install command without changing config.",
        ""
      ].join("\n")
    );
    return 2;
  }

  if (options.force) {
    spawnSync(plan.toolBin, ["mcp", "remove", name], {
      encoding: "utf8",
      stdio: "ignore"
    });
  }

  const result = spawnSync(plan.toolBin, plan.installArgs, {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    io.stderr.write(
      [
        `Failed to install OnPath MCP for ${plan.tool}.`,
        [result.stdout, result.stderr].filter(Boolean).join("\n"),
        "Use --print to inspect the command before rerunning.",
        ""
      ].join("\n")
    );
    return 2;
  }

  writeMcpInstallResult(
    {
      ...plan,
      installed: true,
      toolOutput: [result.stdout, result.stderr].filter(Boolean).join("\n")
    },
    options.json,
    io
  );
  return 0;
}

export function runMcpUninstallCommand(
  options: McpUninstallCommandOptions,
  io: OnPathIo = process
): number {
  const workspace = path.resolve(options.workspace ?? process.cwd());
  const name = options.name ?? "onpath";
  const plan = buildMcpUninstallPlan({
    ...options,
    workspace,
    name
  });

  if (options.print) {
    writeMcpUninstallResult({ ...plan, removed: false }, options.json, io);
    return 0;
  }

  if (plan.tool === "cursor") {
    const removed = uninstallCursorMcp(plan);
    writeMcpUninstallResult({ ...plan, removed }, options.json, io);
    return 0;
  }

  const toolBinary = findExecutable(plan.toolBin);
  if (!toolBinary.found) {
    io.stderr.write(
      [
        `Unable to find ${plan.tool} executable: ${plan.toolBin}`,
        toolBinary.message,
        "Use --tool-bin <path> to point OnPath at the installed tool.",
        "Use --print to inspect the uninstall command without changing config.",
        ""
      ].join("\n")
    );
    return 2;
  }

  const result = spawnSync(plan.toolBin, plan.uninstallArgs, {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    io.stderr.write(
      [
        `Failed to uninstall OnPath MCP for ${plan.tool}.`,
        [result.stdout, result.stderr].filter(Boolean).join("\n"),
        "Use --print to inspect the command before rerunning.",
        ""
      ].join("\n")
    );
    return 2;
  }

  writeMcpUninstallResult(
    {
      ...plan,
      removed: true,
      toolOutput: [result.stdout, result.stderr].filter(Boolean).join("\n")
    },
    options.json,
    io
  );
  return 0;
}

export function runSyncPreviewCommand(
  options: SyncCommandOptions,
  io: OnPathIo = process
): number {
  const resolved = requireSyncSessionOptions(options, io);
  if (!resolved) {
    return 2;
  }

  const store = new EventStore({ databasePath: resolved.db });
  try {
    const events = store.listEvents(resolved.session);
    if (events.length === 0) {
      io.stderr.write(`No events found for session ${resolved.session}.\n`);
      return 2;
    }

    const payloads = buildSyncPayloadsFromEvents(events);
    if (options.json) {
      io.stdout.write(renderSyncPreview(payloads));
      return 0;
    }

    io.stdout.write(
      [
        `Sync preview for session ${resolved.session}`,
        "Remote contacted: no",
        "Upload action: none",
        `Payloads: ${payloads.length}`,
        "",
        renderSyncPreview(payloads)
      ].join("\n")
    );
    return 0;
  } finally {
    store.close();
  }
}

export function runSyncEnqueueCommand(
  options: SyncCommandOptions,
  io: OnPathIo = process
): number {
  const resolved = requireSyncSessionOptions(options, io);
  if (!resolved) {
    return 2;
  }
  if (!options.queue) {
    io.stderr.write("Missing --queue.\n");
    return 2;
  }

  const queuePath = path.resolve(options.queue);
  const store = new EventStore({ databasePath: resolved.db });
  try {
    const events = store.listEvents(resolved.session);
    if (events.length === 0) {
      io.stderr.write(`No events found for session ${resolved.session}.\n`);
      return 2;
    }

    const payloads = buildSyncPayloadsFromEvents(events);
    const queued = enqueueSyncPayloads({ queuePath, payloads });
    for (const entry of queued) {
      store.appendEvent(
        createSyncQueuedEvent({
          sessionId: resolved.session,
          payload: entry.payload,
          queuePath
        })
      );
    }

    if (options.json) {
      io.stdout.write(
        `${JSON.stringify({
          sessionId: resolved.session,
          queued: queued.length,
          queuePathHash: redactPath(queuePath),
          remoteContacted: false,
          payloadClasses: queued.map((entry) => entry.payload.payloadClass)
        })}\n`
      );
      return 0;
    }

    io.stdout.write(
      [
        `Queued ${queued.length} sync payload(s) for session ${resolved.session}.`,
        `Queue path hash: ${redactPath(queuePath)}`,
        "Remote contacted: no",
        "Use `onpath sync preview` to inspect payloads before upload.",
        ""
      ].join("\n")
    );
    return 0;
  } finally {
    store.close();
  }
}

export function runDashboardConnectCommand(
  options: DashboardConnectCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.org) {
    io.stderr.write("Missing --org.\n");
    return 2;
  }
  if (!options.workspace) {
    io.stderr.write("Missing --workspace.\n");
    return 2;
  }

  const origin = normalizeDashboardOrigin(
    options.origin ?? DEFAULT_DASHBOARD_ORIGIN
  );
  const tokenPath = options.store
    ? path.resolve(options.store)
    : defaultLicenseTokenPath();
  const tokenStatus = options.token
    ? storeLicenseToken({ token: options.token, tokenPath })
    : readLicenseStatus(tokenPath);
  if (tokenStatus.state !== "present" || !tokenStatus.tokenHash) {
    writeDashboardConnectResult(
      {
        ok: false,
        origin,
        orgId: options.org,
        workspaceId: options.workspace,
        token: tokenStatus,
        connectionPath: dashboardConnectionPath(options.connection),
        remoteContacted: false
      },
      options.json === true,
      io
    );
    return 2;
  }

  const connection: DashboardConnectionRecord = {
    schemaVersion: 1,
    origin,
    orgId: options.org,
    workspaceId: options.workspace,
    tokenPath,
    tokenHash: tokenStatus.tokenHash,
    connectedAt: new Date().toISOString(),
    remoteContacted: false
  };
  const connectionPath = writeDashboardConnection(
    options.connection,
    connection
  );
  writeDashboardConnectResult(
    {
      ok: true,
      origin,
      orgId: options.org,
      workspaceId: options.workspace,
      token: {
        state: tokenStatus.state,
        tokenPath: tokenStatus.tokenPath,
        tokenHash: tokenStatus.tokenHash
      },
      connectionPath,
      remoteContacted: false
    },
    options.json === true,
    io
  );
  return 0;
}

export async function runDashboardPolicyPullCommand(
  options: DashboardPolicyPullCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const connection = loadDashboardConnection(options);
  if (!connection) {
    io.stderr.write(
      "Missing dashboard connection. Run `onpath dashboard connect --org <id> --workspace <id>` or pass --org and --workspace.\n"
    );
    return 2;
  }

  const token = readUploadToken(options, connection, io);
  if (!token) {
    return 2;
  }

  const cwd = path.resolve(options.cwd ?? process.cwd());
  const outputPath = path.resolve(options.output ?? defaultTeamPolicyPath(cwd));
  const url = dashboardAccountPolicyUrl(connection);

  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json"
      }
    });
  } catch (error) {
    io.stderr.write(`Unable to fetch hosted policy: ${String(error)}\n`);
    return 1;
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    io.stderr.write(
      `Hosted policy response was not valid JSON (${response.status}).\n`
    );
    return 1;
  }

  if (!response.ok) {
    io.stderr.write(
      `Hosted policy request failed (${response.status}): ${dashboardApiErrorMessage(body)}\n`
    );
    return response.status === 401 || response.status === 403 ? 2 : 1;
  }

  let policy: OnPathPolicy;
  try {
    policy = hostedPolicyBodyToOnPathPolicy(body);
  } catch (error) {
    io.stderr.write(`Hosted policy cannot be enrolled: ${String(error)}\n`);
    return 1;
  }

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(policy, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600
  });
  const enrollment = writeTeamPolicyEnrollment(cwd, {
    origin: connection.origin,
    orgId: connection.orgId,
    workspaceId: connection.workspaceId,
    policyPath: outputPath,
    policyHash: hashJson(policy),
    ruleCount: policy.rules.length,
    pulledAt: new Date().toISOString(),
    tokenHash: connection.tokenHash
  });

  writeDashboardPolicyPullResult(
    {
      ok: true,
      origin: connection.origin,
      orgId: connection.orgId,
      workspaceId: connection.workspaceId,
      policyPath: outputPath,
      enrollmentPath: enrollment.enrollmentPath,
      policyHash: enrollment.record.policyHash,
      ruleCount: policy.rules.length,
      tokenHash: connection.tokenHash,
      remoteContacted: true
    },
    options.json === true,
    io
  );
  return 0;
}

export function runDashboardPolicyStatusCommand(
  options: DashboardPolicyStatusCommandOptions,
  io: OnPathIo = process
): number {
  const status = readLocalTeamPolicyStatus(
    resolveCwd(options.cwd),
    options.policy
  );
  if (options.json === true) {
    io.stdout.write(`${JSON.stringify(status)}\n`);
    return status.source === "invalid" ? 1 : 0;
  }
  io.stdout.write(
    [
      "OnPath dashboard policy status",
      `Active: ${status.active ? "yes" : "no"}`,
      `Source: ${status.source}`,
      `Policy file: ${status.policyPath}`,
      `Policy hash: ${status.policyHash ?? "none"}`,
      `Rules: ${status.ruleCount}`,
      status.pulledAt ? `Last pulled: ${status.pulledAt}` : undefined,
      status.orgId && status.workspaceId
        ? `Workspace: ${status.orgId}/${status.workspaceId}`
        : undefined,
      status.origin ? `Origin: ${status.origin}` : undefined,
      "Remote contacted: no",
      status.message,
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
  return status.source === "invalid" ? 1 : 0;
}

export function runDashboardSessionHashCommand(
  options: DashboardSessionHashCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.token) {
    io.stderr.write("Missing --token.\n");
    return 2;
  }
  if (!options.subject) {
    io.stderr.write("Missing --subject.\n");
    return 2;
  }
  if (!options.org) {
    io.stderr.write("Missing --org.\n");
    return 2;
  }
  if (!options.workspace) {
    io.stderr.write("Missing --workspace.\n");
    return 2;
  }
  const role = normalizeDashboardSessionRole(options.role ?? "viewer");
  if (!role) {
    io.stderr.write(
      "Unsupported --role. Use owner, admin, member, viewer, or support.\n"
    );
    return 2;
  }

  const entry = {
    subjectId: options.subject,
    tokenHash: hashString(options.token.trim()).slice(0, 16),
    memberships: [
      {
        orgId: options.org,
        workspaceId: options.workspace,
        role
      }
    ]
  };
  const result = {
    schemaVersion: 1,
    entry,
    remoteContacted: false,
    rawTokenIncluded: false
  };

  if (options.json === true) {
    io.stdout.write(`${safeCloudResultJson(result)}\n`);
    return 0;
  }

  io.stdout.write(
    [
      "Dashboard session manifest entry:",
      JSON.stringify(entry, null, 2),
      "Remote contacted: no",
      "Raw token included: no",
      ""
    ].join("\n")
  );
  return 0;
}

export async function runSyncUploadCommand(
  options: SyncCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const connection = loadDashboardConnection(options);
  if (!connection) {
    io.stderr.write(
      "Missing dashboard connection. Run `onpath dashboard connect --org <id> --workspace <id>` or pass --org and --workspace.\n"
    );
    return 2;
  }

  if (options.queue) {
    return uploadQueuedPayloads(options, connection, io);
  }

  const resolved = requireSyncSessionOptions(options, io);
  if (!resolved) {
    return 2;
  }

  const store = new EventStore({ databasePath: resolved.db });
  try {
    const events = store.listEvents(resolved.session);
    if (events.length === 0) {
      io.stderr.write(`No events found for session ${resolved.session}.\n`);
      return 2;
    }

    const payloads = buildSyncPayloadsFromEvents(events);
    if (payloads.length === 0) {
      io.stderr.write(
        `No redacted dashboard sync payloads found for session ${resolved.session}.\n`
      );
      return 2;
    }

    if (options.dryRun === true) {
      writeSyncUploadDryRun(
        {
          mode: "session",
          orgId: connection.orgId,
          workspaceId: connection.workspaceId,
          origin: connection.origin,
          sessionId: resolved.session,
          payloads
        },
        options.json === true,
        io
      );
      return 0;
    }

    const token = readUploadToken(options, connection, io);
    if (!token) {
      return 2;
    }
    const result = await createCloudClient({
      origin: connection.origin,
      token,
      allowedOrigins: [connection.origin],
      transport: options.transport
    }).uploadDashboardIngest({
      orgId: connection.orgId,
      workspaceId: connection.workspaceId,
      payloads
    });

    for (const payload of payloads) {
      store.appendEvent(
        createSyncCompletedEvent({
          sessionId: resolved.session,
          payload,
          status: result.ok ? "sent" : "failed",
          remoteContacted: result.remoteContacted,
          attempts: 1
        })
      );
    }

    writeSyncUploadResult(
      {
        mode: "session",
        orgId: connection.orgId,
        workspaceId: connection.workspaceId,
        origin: connection.origin,
        sessionId: resolved.session,
        payloadCount: payloads.length,
        result
      },
      options.json === true,
      io
    );
    return result.ok ? 0 : 1;
  } finally {
    store.close();
  }
}

async function uploadQueuedPayloads(
  options: SyncCommandOptions,
  connection: DashboardConnectionRecord,
  io: OnPathIo
): Promise<number> {
  if (!options.queue) {
    io.stderr.write("Missing --queue.\n");
    return 2;
  }
  const queuePath = path.resolve(options.queue);
  const entries = readSyncQueue(queuePath);
  const payloads = entries.map((entry) => entry.payload);

  if (payloads.length === 0) {
    if (options.json) {
      io.stdout.write(
        `${JSON.stringify({
          mode: "queue",
          orgId: connection.orgId,
          workspaceId: connection.workspaceId,
          origin: connection.origin,
          queuePathHash: redactPath(queuePath),
          payloadCount: 0,
          remoteContacted: false,
          dryRun: options.dryRun === true
        })}\n`
      );
      return 0;
    }
    io.stdout.write("No queued payloads are due for upload.\n");
    return 0;
  }

  if (options.dryRun === true) {
    writeSyncUploadDryRun(
      {
        mode: "queue",
        orgId: connection.orgId,
        workspaceId: connection.workspaceId,
        origin: connection.origin,
        queuePath,
        payloads
      },
      options.json === true,
      io
    );
    return 0;
  }

  const token = readUploadToken(options, connection, io);
  if (!token) {
    return 2;
  }
  const client = createCloudClient({
    origin: connection.origin,
    token,
    allowedOrigins: [connection.origin],
    transport: options.transport
  });
  const result = await flushSyncQueue({
    queuePath,
    now: new Date().toISOString(),
    maxBatchSize: options.maxBatchSize,
    client: {
      send: async (batch) => {
        const upload = await client.uploadDashboardIngest({
          orgId: connection.orgId,
          workspaceId: connection.workspaceId,
          payloads: batch
        });
        return {
          ok: upload.ok,
          remoteContacted: upload.remoteContacted,
          statusCode: upload.status,
          message: upload.ok
            ? "dashboard upload accepted"
            : upload.error.message
        };
      }
    }
  });

  if (options.json) {
    io.stdout.write(
      `${JSON.stringify({
        mode: "queue",
        orgId: connection.orgId,
        workspaceId: connection.workspaceId,
        origin: connection.origin,
        queuePathHash: redactPath(queuePath),
        ...result
      })}\n`
    );
    return result.failed === 0 ? 0 : 1;
  }

  io.stdout.write(
    [
      `Uploaded queued dashboard payloads for ${connection.orgId}/${connection.workspaceId}.`,
      `Queue path hash: ${redactPath(queuePath)}`,
      `Attempted: ${result.attempted}`,
      `Sent: ${result.sent}`,
      `Failed: ${result.failed}`,
      `Retained: ${result.retained}`,
      `Remote contacted: ${result.remoteContacted ? "yes" : "no"}`,
      result.failed > 0
        ? "Failed uploads were retained with retry metadata."
        : undefined,
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
  return result.failed === 0 ? 0 : 1;
}

function writeSyncUploadDryRun(
  input: {
    mode: "session" | "queue";
    orgId: string;
    workspaceId: string;
    origin: string;
    sessionId?: string;
    queuePath?: string;
    payloads: ReturnType<typeof buildSyncPayloadsFromEvents>;
  },
  json: boolean,
  io: OnPathIo
): void {
  const payloadClasses = input.payloads.map((payload) => payload.payloadClass);
  if (json) {
    io.stdout.write(
      `${JSON.stringify({
        mode: input.mode,
        dryRun: true,
        previewMatchesUpload: true,
        remoteContacted: false,
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        origin: input.origin,
        sessionId: input.sessionId,
        queuePathHash: input.queuePath
          ? redactPath(input.queuePath)
          : undefined,
        payloadCount: input.payloads.length,
        payloadClasses,
        payloads: input.payloads
      })}\n`
    );
    return;
  }

  io.stdout.write(
    [
      `Dashboard upload dry run for ${input.orgId}/${input.workspaceId}.`,
      "Remote contacted: no",
      "Preview matches upload: yes",
      input.sessionId ? `Session: ${input.sessionId}` : undefined,
      input.queuePath
        ? `Queue path hash: ${redactPath(input.queuePath)}`
        : undefined,
      `Payloads: ${input.payloads.length}`,
      `Payload classes: ${payloadClasses.join(", ") || "none"}`,
      "",
      renderSyncPreview(input.payloads)
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
}

function writeSyncUploadResult(
  input: {
    mode: "session";
    orgId: string;
    workspaceId: string;
    origin: string;
    sessionId: string;
    payloadCount: number;
    result: Awaited<
      ReturnType<ReturnType<typeof createCloudClient>["uploadDashboardIngest"]>
    >;
  },
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(
      `${safeCloudResultJson({
        mode: input.mode,
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        origin: input.origin,
        sessionId: input.sessionId,
        payloadCount: input.payloadCount,
        upload: input.result
      })}\n`
    );
    return;
  }

  io.stdout.write(
    [
      `Dashboard upload for session ${input.sessionId}`,
      `Workspace: ${input.orgId}/${input.workspaceId}`,
      `Payloads: ${input.payloadCount}`,
      `Remote contacted: ${input.result.remoteContacted ? "yes" : "no"}`,
      input.result.ok
        ? `Upload accepted: ${input.result.data.acceptedPayloads} new, ${input.result.data.duplicatePayloads} duplicate`
        : `Upload failed: ${input.result.error.code}`,
      input.result.ok
        ? undefined
        : "Local monitoring remains available; no raw local data was uploaded.",
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
}

function writeSupportUploadDryRun(
  input: {
    orgId: string;
    workspaceId: string;
    origin: string;
    bundlePath: string;
    bundleHash: string;
    payload: ReturnType<typeof buildSupportBundlePayload>;
    dashboardSupportBundle: ReturnType<
      typeof buildDashboardSupportBundleSummary
    >;
  },
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(
      `${JSON.stringify({
        mode: "support-bundle",
        dryRun: true,
        remoteContacted: false,
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        origin: input.origin,
        bundlePathHash: redactPath(input.bundlePath),
        bundleHash: input.bundleHash,
        payloadClass: input.payload.payloadClass,
        explicitSupportConsent: input.payload.explicitSupportConsent,
        payload: input.payload,
        dashboardSupportBundle: input.dashboardSupportBundle
      })}\n`
    );
    return;
  }

  io.stdout.write(
    [
      `Support upload dry run for ${input.orgId}/${input.workspaceId}.`,
      "Remote contacted: no",
      `Bundle path hash: ${redactPath(input.bundlePath)}`,
      `Bundle hash: ${input.bundleHash}`,
      "Payload class: support-bundle",
      "Explicit support consent: yes",
      "Full diagnostics bundle uploaded: no",
      ""
    ].join("\n")
  );
}

function writeSupportUploadResult(
  input: {
    orgId: string;
    workspaceId: string;
    origin: string;
    bundlePath: string;
    bundleHash: string;
    payload: ReturnType<typeof buildSupportBundlePayload>;
    dashboardSupportBundle: ReturnType<
      typeof buildDashboardSupportBundleSummary
    >;
    result: Awaited<
      ReturnType<
        ReturnType<typeof createCloudClient>["uploadDashboardSupportBundle"]
      >
    >;
  },
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(
      `${safeCloudResultJson({
        mode: "support-bundle",
        orgId: input.orgId,
        workspaceId: input.workspaceId,
        origin: input.origin,
        bundlePathHash: redactPath(input.bundlePath),
        bundleHash: input.bundleHash,
        payloadClass: input.payload.payloadClass,
        explicitSupportConsent: input.payload.explicitSupportConsent,
        dashboardSupportBundle: input.dashboardSupportBundle,
        upload: input.result
      })}\n`
    );
    return;
  }

  io.stdout.write(
    [
      "Support bundle upload",
      `Workspace: ${input.orgId}/${input.workspaceId}`,
      `Bundle path hash: ${redactPath(input.bundlePath)}`,
      `Bundle hash: ${input.bundleHash}`,
      "Payload class: support-bundle",
      "Full diagnostics bundle uploaded: no",
      `Remote contacted: ${input.result.remoteContacted ? "yes" : "no"}`,
      input.result.ok
        ? `Upload accepted for workspace ${input.result.data.workspaceId}`
        : `Upload failed: ${input.result.error.code}`,
      input.result.ok
        ? undefined
        : "Local monitoring remains available; no raw local data was uploaded.",
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
}

function buildDashboardSupportBundleSummary(input: {
  bundle: unknown;
  payload: ReturnType<typeof buildSupportBundlePayload>;
}) {
  const bundle =
    input.bundle && typeof input.bundle === "object"
      ? (input.bundle as {
          version?: unknown;
          runtimeMode?: unknown;
          runtime?: {
            runtimeMode?: unknown;
            target?: unknown;
            remoteContacted?: unknown;
          };
          redaction?: Record<string, unknown>;
          status?: {
            sessions?: { total?: unknown };
            findings?: { total?: unknown };
            sessionCount?: unknown;
            findingCount?: unknown;
            latestSession?: { id?: unknown };
            latestSessionId?: unknown;
          };
          sessions?: unknown;
        })
      : {};
  const redaction = bundle.redaction ?? {};
  const sessions = Array.isArray(bundle.sessions) ? bundle.sessions : [];
  const status = bundle.status ?? {};
  const latestSessionId =
    typeof status.latestSessionId === "string"
      ? status.latestSessionId
      : typeof status.latestSession?.id === "string"
        ? status.latestSession.id
        : input.payload.sessionId;

  return {
    schemaVersion: 1 as const,
    product: "onpath" as const,
    version:
      typeof bundle.version === "string"
        ? bundle.version
        : readCliPackageVersion(),
    runtime: {
      remoteContacted: false as const,
      runtimeMode:
        typeof bundle.runtime?.runtimeMode === "string"
          ? bundle.runtime.runtimeMode
          : typeof bundle.runtimeMode === "string"
            ? bundle.runtimeMode
            : undefined,
      target:
        typeof bundle.runtime?.target === "string"
          ? bundle.runtime.target
          : undefined
    },
    redaction: {
      mode:
        typeof redaction.mode === "string" ? redaction.mode : "strict-support",
      rawIncluded: false as const,
      rawSqliteIncluded: false as const,
      rawTerminalIncluded: false as const,
      rawCommandIncluded: false as const,
      rawLocalPathsIncluded: false as const,
      sourceSnippetsIncluded: false as const
    },
    status: {
      sessionCount: numberOrUndefined(
        status.sessionCount ?? status.sessions?.total ?? sessions.length
      ),
      findingCount: numberOrUndefined(
        status.findingCount ?? status.findings?.total
      ),
      latestSessionId
    },
    consent: {
      explicitSupportConsent: true as const,
      reasonHash: input.payload.reasonHash,
      supportBundleId: input.payload.supportBundleId,
      confirmedAt: input.payload.confirmedAt
    }
  };
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function loadDashboardConnection(
  options: SyncCommandOptions
): DashboardConnectionRecord | undefined {
  const fileConnection = readDashboardConnection(options.connection);
  const orgId = options.org ?? fileConnection?.orgId;
  const workspaceId = options.workspace ?? fileConnection?.workspaceId;
  const origin = normalizeDashboardOrigin(
    options.origin ?? fileConnection?.origin ?? DEFAULT_DASHBOARD_ORIGIN
  );
  const tokenPath = options.store
    ? path.resolve(options.store)
    : (fileConnection?.tokenPath ?? defaultLicenseTokenPath());
  const tokenHash =
    options.token !== undefined
      ? hashString(options.token).slice(0, 16)
      : (fileConnection?.tokenHash ?? readLicenseStatus(tokenPath).tokenHash);

  if (!orgId || !workspaceId || !tokenHash) {
    return undefined;
  }

  return {
    schemaVersion: 1,
    origin,
    orgId,
    workspaceId,
    tokenPath,
    tokenHash,
    connectedAt: fileConnection?.connectedAt ?? new Date().toISOString(),
    remoteContacted: false
  };
}

function readUploadToken(
  options: SyncCommandOptions,
  connection: DashboardConnectionRecord,
  io: OnPathIo
): string | undefined {
  if (options.token) {
    return options.token;
  }
  const stored = readStoredLicenseToken(options.store ?? connection.tokenPath);
  if (stored.ok) {
    return stored.token;
  }
  io.stderr.write(
    `${stored.status.message} Run \`onpath dashboard connect --token <token>\` or pass --token.\n`
  );
  return undefined;
}

export async function runCloudStatusCommand(
  options: CloudCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const license = readLicenseStatus(options.store);
  const cloud = await createDisabledCloudClient().getEntitlementStatus();
  const status = {
    sourceBuild: true,
    remoteContacted: false,
    localMonitoringRequiresCloud: false,
    license: {
      state: license.state,
      tokenPath: license.tokenPath,
      tokenHash: license.tokenHash
    },
    cloud
  };

  if (options.json) {
    io.stdout.write(`${safeCloudResultJson(status)}\n`);
    return license.state === "invalid" ? 2 : 0;
  }

  io.stdout.write(
    [
      `License status: ${license.state}`,
      license.tokenHash ? `Token hash: ${license.tokenHash}` : undefined,
      "Cloud API: disabled/offline in public source builds.",
      "Remote contacted: no",
      "Local monitoring requires cloud: no",
      status.cloud.ok
        ? `Entitlement status: ${status.cloud.data.state}`
        : `Entitlement status: ${status.cloud.error.code}`,
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );

  return license.state === "invalid" ? 2 : 0;
}

export function runIdeSnapshotCommand(
  options: IdeCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.db) {
    io.stderr.write("Missing --db.\n");
    return 2;
  }
  if (!options.session) {
    io.stderr.write("Missing --session.\n");
    return 2;
  }

  const snapshot = buildIdeSnapshot({
    databasePath: options.db,
    sessionId: options.session,
    includeReportText: options.reportText === true,
    includeLocalReportPath: options.localReportPath === true
  });

  if (options.json) {
    io.stdout.write(renderIdeSnapshot(snapshot));
    return snapshot.activation.status === "missing-session" ? 2 : 0;
  }

  io.stdout.write(
    [
      `IDE snapshot for session ${snapshot.session.id}`,
      `Activation: ${snapshot.activation.status}`,
      `Findings: ${snapshot.findings.length}`,
      `Reports: ${snapshot.reports.length}`,
      "Read only: yes",
      "Remote contacted: no",
      "PTY control: no",
      "Shell execution: no",
      ""
    ].join("\n")
  );
  return snapshot.activation.status === "missing-session" ? 2 : 0;
}

export function runAnalyticsSummaryCommand(
  options: AnalyticsCommandOptions,
  io: OnPathIo = process
): number {
  if (!options.queue) {
    io.stderr.write("Missing --queue.\n");
    return 2;
  }

  const entries = readSyncQueue(options.queue);
  const deletedSessionIds = [
    ...(options.deleteSession ?? []),
    ...(options.deletedSessions
      ? readDeletedSessionIds(options.deletedSessions)
      : [])
  ];
  const summary = buildOrganizationAnalytics(
    entries.map((entry) => entry.payload),
    {
      privacyThreshold: options.privacyThreshold,
      retentionDays: options.retentionDays,
      deletedSessionIds
    }
  );

  if (options.json) {
    io.stdout.write(renderOrganizationAnalytics(summary));
    return 0;
  }

  io.stdout.write(
    [
      "Organization analytics summary",
      `Payloads retained: ${summary.retainedPayloadCount}/${summary.sourcePayloadCount}`,
      `Deleted sessions excluded: ${summary.deletedSessionCount}`,
      `Privacy threshold: ${summary.privacyThreshold}`,
      `Sessions monitored: ${metricText(summary.sessionsMonitored)}`,
      `Blocked sessions: ${metricText(summary.blockedSessions)}`,
      `Intervention actions: ${metricListText(summary.interventionsByAction)}`,
      `Intervention resolutions: ${metricListText(summary.interventionResolutions)}`,
      `Stuck-loop rate: ${summary.stuckLoopRate.suppressed ? "suppressed" : summary.stuckLoopRate.rate}`,
      ""
    ].join("\n")
  );
  return 0;
}

export function runSupportBundleCommand(
  options: SupportBundleCommandOptions,
  io: OnPathIo = process
): number {
  const resolved = resolveLocalDatabase(options);
  const outputPath = options.output
    ? path.resolve(options.output)
    : path.join(
        resolved.dataDir,
        "support",
        `onpath-support-${new Date().toISOString().replace(/[:.]/gu, "-")}.json`
      );
  const bundle = buildSupportBundle(resolved, options.limit ?? 5);
  const rendered = `${JSON.stringify(bundle, null, 2)}\n`;
  const privacy = verifySupportBundleText(rendered);

  if (!privacy.ok) {
    io.stderr.write(
      [
        "Refusing to write support bundle because privacy checks failed.",
        ...privacy.issues.map((issue) => `- ${issue}`),
        ""
      ].join("\n")
    );
    return 3;
  }

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, rendered, "utf8");

  const result = {
    schemaVersion: 1,
    written: true,
    bundlePath: options.redacted === false ? outputPath : undefined,
    bundlePathHash: redactPath(outputPath),
    redaction: bundle.redaction,
    privacy,
    sessionCount: bundle.sessions.length,
    findingCount: bundle.sessions.reduce(
      (total, session) => total + session.findingCount,
      0
    ),
    remoteContacted: false
  };

  if (options.json) {
    io.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }

  io.stdout.write(
    [
      "OnPath support bundle written.",
      `Bundle path hash: ${result.bundlePathHash}`,
      `Sessions summarized: ${result.sessionCount}`,
      `Findings summarized: ${result.findingCount}`,
      "Redaction: strict",
      "Raw SQLite included: no",
      "Raw terminal transcripts included: no",
      "Remote contacted: no",
      ""
    ].join("\n")
  );
  return 0;
}

export async function runSupportUploadCommand(
  options: SupportUploadCommandOptions,
  io: OnPathIo = process
): Promise<number> {
  const connection = loadDashboardConnection(options);
  if (!connection) {
    io.stderr.write(
      "Missing dashboard connection. Run `onpath dashboard connect --org <id> --workspace <id>` or pass --org and --workspace.\n"
    );
    return 2;
  }
  if (!options.bundle) {
    io.stderr.write("Missing --bundle.\n");
    return 2;
  }
  if (!options.session) {
    io.stderr.write("Missing --session.\n");
    return 2;
  }
  if (!options.reason) {
    io.stderr.write("Missing --reason.\n");
    return 2;
  }

  const bundlePath = path.resolve(options.bundle);
  if (!existsSync(bundlePath)) {
    io.stderr.write("Support bundle file was not found.\n");
    return 2;
  }

  const bundleText = readFileSync(bundlePath, "utf8");
  const privacy = verifySupportBundleText(bundleText);
  if (!privacy.ok) {
    io.stderr.write(
      [
        "Refusing to upload support bundle because privacy checks failed.",
        ...privacy.issues.map((issue) => `- ${issue}`),
        ""
      ].join("\n")
    );
    return 3;
  }

  let bundle: unknown;
  try {
    bundle = JSON.parse(bundleText) as unknown;
  } catch {
    io.stderr.write("Support bundle must be valid JSON.\n");
    return 2;
  }

  const strict = validateStrictSupportBundle(bundle);
  if (!strict.ok) {
    io.stderr.write(
      [
        "Refusing to upload support bundle because strict redaction metadata is missing.",
        ...strict.issues.map((issue) => `- ${issue}`),
        ""
      ].join("\n")
    );
    return 3;
  }

  const bundleHash = hashString(bundleText).slice(0, 16);
  const payload = buildSupportBundlePayload({
    sessionId: options.session,
    reason: options.reason,
    includedPayloadIds: [`support-bundle:${bundleHash}`]
  });
  const dashboardSupportBundle = buildDashboardSupportBundleSummary({
    bundle,
    payload
  });

  if (options.dryRun === true) {
    writeSupportUploadDryRun(
      {
        orgId: connection.orgId,
        workspaceId: connection.workspaceId,
        origin: connection.origin,
        bundlePath,
        bundleHash,
        payload,
        dashboardSupportBundle
      },
      options.json === true,
      io
    );
    return 0;
  }

  const token = readUploadToken(options, connection, io);
  if (!token) {
    return 2;
  }
  const result = await createCloudClient({
    origin: connection.origin,
    token,
    allowedOrigins: [connection.origin],
    transport: options.transport
  }).uploadDashboardSupportBundle({
    orgId: connection.orgId,
    workspaceId: connection.workspaceId,
    supportBundle: dashboardSupportBundle
  });

  writeSupportUploadResult(
    {
      orgId: connection.orgId,
      workspaceId: connection.workspaceId,
      origin: connection.origin,
      bundlePath,
      bundleHash,
      payload,
      dashboardSupportBundle,
      result
    },
    options.json === true,
    io
  );
  return result.ok ? 0 : 1;
}

type SupportBundleResolvedPaths = {
  cwd: string;
  dataDir: string;
  databasePath: string;
};

type SupportBundlePrivacyCheck = {
  ok: boolean;
  issues: string[];
};

function buildSupportBundle(
  resolved: SupportBundleResolvedPaths,
  limit: number
) {
  const checks = [
    checkNodeVersion(),
    checkDirectory(resolved.cwd),
    checkDataDirectoryWritable(resolved.dataDir),
    checkSqlite(resolved.dataDir),
    checkPtyDependency(),
    checkInteractivePauseSupport(),
    checkClipboardSupport(),
    checkSourceBuildBoundary()
  ];
  const mcpEntrypoint = resolveMcpServerEntrypoint();
  const databaseExists = existsSync(resolved.databasePath);
  const database = readDatabaseStatus(resolved.databasePath);
  const daemonState = getDaemonStatus(resolved.cwd);
  const sessions = databaseExists
    ? readSupportSessionSummaries(resolved.databasePath, limit)
    : [];
  const toolBinaries = Object.fromEntries(
    Object.entries({
      codex: findExecutable("codex"),
      claude: findExecutable("claude"),
      cursorAgent: findExecutable("cursor-agent")
    }).map(([tool, binary]) => [
      tool,
      {
        command: binary.command,
        found: binary.found,
        pathHash: binary.path ? redactPath(binary.path) : undefined
      }
    ])
  );

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    version: readCliPackageVersion(),
    sourceBuild: true,
    runtimeMode: detectRuntimeMode(),
    remoteContacted: false,
    redaction: {
      mode: "strict-support",
      rawIncluded: false,
      rawSqliteIncluded: false,
      rawTerminalIncluded: false,
      rawCommandIncluded: false,
      rawPathsIncluded: false,
      sourceSnippetsIncluded: false
    },
    excludedByDefault: [
      "local SQLite database file",
      "raw terminal transcripts",
      "raw command text",
      "raw local paths",
      "tokens and secrets",
      "source snippets",
      "private repository URLs"
    ],
    local: {
      cwdHash: redactPath(resolved.cwd),
      dataDirHash: redactPath(resolved.dataDir),
      databasePathHash: redactPath(resolved.databasePath),
      databaseExists,
      localMonitoringRequiresDaemon: false
    },
    doctor: {
      ok: !checks.some((check) => check.status === "fail"),
      nodeVersion: process.versions.node,
      checks,
      dataDirectory: {
        writable:
          checks.find((check) => check.name === "data-directory")?.status ===
          "pass"
      },
      mcpServer: {
        entrypointHash: redactPath(mcpEntrypoint),
        exists: existsSync(mcpEntrypoint),
        commandHash: hashJson([process.execPath, mcpEntrypoint, "--workspace"])
      },
      toolBinaries,
      database: {
        exists: databaseExists,
        sessionCount: database.sessions.total,
        latestSession: database.latestSession
      }
    },
    status: {
      daemon: redactedDaemonStatus(daemonState),
      sessions: database.sessions,
      findings: database.findings,
      latestSession: database.latestSession
    },
    sessions
  };
}

function redactedDaemonStatus(status: ReturnType<typeof getDaemonStatus>) {
  return {
    state: status.state,
    mode: status.mode,
    healthy: status.healthy,
    pid: status.pid,
    startedAt: status.startedAt,
    heartbeatAt: status.heartbeatAt,
    cwdHash: redactPath(status.cwd),
    dataDirHash: redactPath(status.dataDir),
    statePathHash: redactPath(status.statePath),
    socketPathHash: redactPath(status.socketPath),
    remoteContacted: status.remoteContacted,
    ownsSessions: status.ownsSessions,
    message: status.message
  };
}

function readSupportSessionSummaries(databasePath: string, limit: number) {
  const store = new EventStore({ databasePath });
  try {
    return store.listSessions(limit).map((session) => {
      const events = store.listEvents(session.id);
      const findings = store.listFindings(session.id);
      const reports = store.listReports(session.id);
      const ended = events.find((event) => event.type === "session.ended");
      const findingPayloads = events
        .filter(
          (
            event
          ): event is Extract<OnPathEvent, { type: "detector.finding" }> =>
            event.type === "detector.finding"
        )
        .map((event) => event.payload);
      const reportPath =
        reports.at(-1)?.path ??
        path.join(path.dirname(databasePath), "reports", `${session.id}.md`);
      const reportPreview = truncateText(
        renderMarkdownReport({
          sessionId: session.id,
          cwd: session.cwd,
          command: session.command,
          events,
          findings: findingPayloads,
          reportPath,
          startedAt: session.startedAt,
          endedAt: session.endedAt ?? new Date().toISOString(),
          exitCode:
            ended?.type === "session.ended" ? ended.payload.exitCode : null,
          redactPaths: true,
          includeRawLocalData: false
        }),
        4000
      );

      return {
        id: session.id,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        status: session.status,
        adapterName: session.adapterName,
        cwdHash: redactPath(session.cwd),
        commandHash: hashJson(session.command),
        eventCount: session.eventCount,
        findingCount: session.findingCount,
        reportCount: session.reportCount,
        eventTypes: eventTypeCounts(events),
        findings: findings.map((finding) => ({
          id: finding.id,
          detectorId: finding.detectorId,
          severity: finding.severity,
          createdAt: finding.createdAt,
          evidenceHash: hashJson(finding.evidence),
          recoveryPromptHash: finding.recoveryPrompt
            ? hashString(finding.recoveryPrompt)
            : undefined
        })),
        reports: reports.map((report) => ({
          id: report.id,
          generatedAt: report.generatedAt,
          pathHash: redactPath(report.path)
        })),
        redactedReportPreview: reportPreview
      };
    });
  } finally {
    store.close();
  }
}

function eventTypeCounts(events: OnPathEvent[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const event of events) {
    counts[event.type] = (counts[event.type] ?? 0) + 1;
  }
  return counts;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}\n[truncated]\n`;
}

function verifySupportBundleText(text: string): SupportBundlePrivacyCheck {
  const checks: Array<[RegExp, string]> = [
    [/\/Users\//u, "raw macOS home path"],
    [/\/home\/[^/"\s]+/u, "raw Linux home path"],
    [/[A-Za-z]:\\\\/u, "raw Windows path"],
    [/\/tmp\/onpath-[^\s"']+/u, "raw OnPath temp path"],
    [/\.onpath\/events\.sqlite/u, "raw SQLite database path"],
    [
      /\b(?:sk|pk|rk|ghp|github_pat)_[A-Za-z0-9_=-]{8,}\b/u,
      "secret-looking token"
    ],
    [
      /\b(?:api[_-]?key|token|secret|password)\s*[:=]/iu,
      "secret assignment text"
    ]
  ];
  const issues = checks
    .filter(([pattern]) => pattern.test(text))
    .map(([, issue]) => issue);
  return {
    ok: issues.length === 0,
    issues
  };
}

function validateStrictSupportBundle(
  value: unknown
): SupportBundlePrivacyCheck {
  const issues: string[] = [];
  if (!value || typeof value !== "object") {
    return { ok: false, issues: ["support bundle is not an object"] };
  }
  const bundle = value as {
    schemaVersion?: unknown;
    remoteContacted?: unknown;
    runtime?: { remoteContacted?: unknown };
    redaction?: Record<string, unknown>;
    privacy?: { ok?: unknown };
  };
  if (bundle.schemaVersion !== 1) {
    issues.push("schemaVersion must be 1");
  }
  const redaction = bundle.redaction;
  if (!redaction || typeof redaction !== "object") {
    issues.push("redaction metadata is missing");
  } else {
    for (const key of [
      "rawIncluded",
      "rawSqliteIncluded",
      "rawTerminalIncluded",
      "rawCommandIncluded",
      "sourceSnippetsIncluded"
    ]) {
      if (redaction[key] !== false) {
        issues.push(`${key} must be false`);
      }
    }
    const rawLocalPathsIncluded =
      redaction.rawLocalPathsIncluded ?? redaction.rawPathsIncluded;
    if (rawLocalPathsIncluded !== false) {
      issues.push("raw local paths must be excluded");
    }
  }
  const remoteContacted =
    bundle.remoteContacted ?? bundle.runtime?.remoteContacted;
  if (remoteContacted !== false) {
    issues.push("remoteContacted must be false before upload");
  }
  if (bundle.privacy?.ok === false) {
    issues.push("privacy scanner did not pass");
  }
  return {
    ok: issues.length === 0,
    issues
  };
}

type McpInstallPlan = {
  tool: McpInstallTool;
  toolBin: string;
  name: string;
  workspace: string;
  serverCommand: string[];
  installArgs: string[];
  configPath?: string;
  nextSteps: string[];
};

type McpUninstallPlan = {
  tool: McpInstallTool;
  toolBin: string;
  name: string;
  workspace: string;
  uninstallArgs: string[];
  configPath?: string;
  nextSteps: string[];
};

function buildMcpInstallPlan(
  options: McpInstallCommandOptions & {
    workspace: string;
    name: string;
    serverCommand: string[];
  }
): McpInstallPlan {
  if (options.tool === "codex") {
    return {
      tool: options.tool,
      toolBin: options.toolBin ?? "codex",
      name: options.name,
      workspace: options.workspace,
      serverCommand: options.serverCommand,
      installArgs: ["mcp", "add", options.name, "--", ...options.serverCommand],
      nextSteps: [
        `Run \`codex mcp get ${options.name}\` to verify the server.`,
        "Run a monitored session with `onpath run -- codex ...`, then ask Codex to use OnPath to inspect the latest local session."
      ]
    };
  }

  if (options.tool === "claude") {
    const scope = options.scope ?? "local";
    return {
      tool: options.tool,
      toolBin: options.toolBin ?? "claude",
      name: options.name,
      workspace: options.workspace,
      serverCommand: options.serverCommand,
      installArgs: [
        "mcp",
        "add",
        "--scope",
        scope,
        options.name,
        "--",
        ...options.serverCommand
      ],
      nextSteps: [
        `Run \`claude mcp get ${options.name}\` to verify the server.`,
        "Run a monitored session with `onpath run -- claude ...`, then ask Claude to use OnPath to inspect the latest local session."
      ]
    };
  }

  const scope = options.scope ?? "project";
  const configPath =
    scope === "user"
      ? path.join(homedir(), ".cursor", "mcp.json")
      : path.join(options.workspace, ".cursor", "mcp.json");
  return {
    tool: options.tool,
    toolBin: options.toolBin ?? "cursor-agent",
    name: options.name,
    workspace: options.workspace,
    serverCommand: options.serverCommand,
    installArgs: [],
    configPath,
    nextSteps: [
      `Run \`cursor-agent mcp list\` in ${options.workspace} to verify the server.`,
      "Run a monitored session with `onpath run -- cursor-agent ...`, then ask Cursor Agent to use OnPath to inspect the latest local session."
    ]
  };
}

function buildMcpUninstallPlan(
  options: McpUninstallCommandOptions & {
    workspace: string;
    name: string;
  }
): McpUninstallPlan {
  if (options.tool === "codex") {
    return {
      tool: options.tool,
      toolBin: options.toolBin ?? "codex",
      name: options.name,
      workspace: options.workspace,
      uninstallArgs: ["mcp", "remove", options.name],
      nextSteps: [
        `Run \`codex mcp get ${options.name}\` to confirm the server is gone.`,
        "Delete local session data with `onpath data delete --session <id>` or remove the workspace `.onpath` directory when you no longer need it."
      ]
    };
  }

  if (options.tool === "claude") {
    return {
      tool: options.tool,
      toolBin: options.toolBin ?? "claude",
      name: options.name,
      workspace: options.workspace,
      uninstallArgs: ["mcp", "remove", options.name],
      nextSteps: [
        `Run \`claude mcp get ${options.name}\` to confirm the server is gone.`,
        "Delete local session data with `onpath data delete --session <id>` or remove the workspace `.onpath` directory when you no longer need it."
      ]
    };
  }

  const scope = options.scope ?? "project";
  const configPath =
    scope === "user"
      ? path.join(homedir(), ".cursor", "mcp.json")
      : path.join(options.workspace, ".cursor", "mcp.json");
  return {
    tool: options.tool,
    toolBin: options.toolBin ?? "cursor-agent",
    name: options.name,
    workspace: options.workspace,
    uninstallArgs: [],
    configPath,
    nextSteps: [
      `Run \`cursor-agent mcp list\` in ${options.workspace} to confirm the server is gone.`,
      "Delete local session data with `onpath data delete --session <id>` or remove the workspace `.onpath` directory when you no longer need it."
    ]
  };
}

function installCursorMcp(plan: McpInstallPlan): void {
  if (!plan.configPath) {
    throw new Error("Cursor MCP install requires a config path.");
  }

  const existing = readJsonObject(plan.configPath);
  const mcpServers =
    typeof existing.mcpServers === "object" &&
    existing.mcpServers !== null &&
    !Array.isArray(existing.mcpServers)
      ? (existing.mcpServers as Record<string, unknown>)
      : {};
  const [command, ...args] = plan.serverCommand;
  existing.mcpServers = {
    ...mcpServers,
    [plan.name]: {
      command,
      args
    }
  };
  mkdirSync(path.dirname(plan.configPath), { recursive: true });
  writeFileSync(
    plan.configPath,
    `${JSON.stringify(existing, null, 2)}\n`,
    "utf8"
  );
}

function uninstallCursorMcp(plan: McpUninstallPlan): boolean {
  if (!plan.configPath || !existsSync(plan.configPath)) {
    return false;
  }

  const existing = readJsonObject(plan.configPath);
  if (
    typeof existing.mcpServers !== "object" ||
    existing.mcpServers === null ||
    Array.isArray(existing.mcpServers)
  ) {
    return false;
  }

  const mcpServers = existing.mcpServers as Record<string, unknown>;
  const removed = Object.hasOwn(mcpServers, plan.name);
  delete mcpServers[plan.name];
  existing.mcpServers = mcpServers;
  writeFileSync(
    plan.configPath,
    `${JSON.stringify(existing, null, 2)}\n`,
    "utf8"
  );
  return removed;
}

function readJsonObject(filePath: string): Record<string, unknown> {
  if (!existsSync(filePath)) {
    return {};
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected JSON object in ${filePath}.`);
  }
  return parsed as Record<string, unknown>;
}

function writeMcpInstallResult(
  result: McpInstallPlan & { installed: boolean; toolOutput?: string },
  json = false,
  io: OnPathIo = process
): void {
  const output = {
    schemaVersion: 1,
    installed: result.installed,
    tool: result.tool,
    name: result.name,
    workspace: result.workspace,
    command: result.tool === "cursor" ? undefined : result.toolBin,
    args: result.tool === "cursor" ? undefined : result.installArgs,
    configPath: result.configPath,
    serverCommand: result.serverCommand,
    remoteContacted: false,
    requiresToken: false,
    readOnly: true,
    nextSteps: result.nextSteps,
    toolOutput: result.toolOutput
  };

  if (json) {
    io.stdout.write(`${JSON.stringify(output)}\n`);
    return;
  }

  io.stdout.write(
    [
      result.installed
        ? `OnPath MCP installed for ${result.tool}.`
        : `OnPath MCP install plan for ${result.tool}.`,
      `Name: ${result.name}`,
      `Workspace: ${result.workspace}`,
      result.configPath
        ? `Config file: ${result.configPath}`
        : `Install command: ${[result.toolBin, ...result.installArgs].join(" ")}`,
      `MCP server: ${result.serverCommand.join(" ")}`,
      "Remote contacted by OnPath: no",
      "Next steps:",
      ...result.nextSteps.map((step) => `- ${step}`),
      ""
    ].join("\n")
  );
}

function writeMcpUninstallResult(
  result: McpUninstallPlan & { removed: boolean; toolOutput?: string },
  json = false,
  io: OnPathIo = process
): void {
  const output = {
    schemaVersion: 1,
    removed: result.removed,
    tool: result.tool,
    name: result.name,
    workspace: result.workspace,
    command: result.tool === "cursor" ? undefined : result.toolBin,
    args: result.tool === "cursor" ? undefined : result.uninstallArgs,
    configPath: result.configPath,
    remoteContacted: false,
    requiresToken: false,
    mutatesToolConfig: true,
    serverReadOnly: true,
    nextSteps: result.nextSteps,
    toolOutput: result.toolOutput
  };

  if (json) {
    io.stdout.write(`${JSON.stringify(output)}\n`);
    return;
  }

  io.stdout.write(
    [
      result.removed
        ? `OnPath MCP removed for ${result.tool}.`
        : `OnPath MCP uninstall plan for ${result.tool}.`,
      `Name: ${result.name}`,
      `Workspace: ${result.workspace}`,
      result.configPath
        ? `Config file: ${result.configPath}`
        : `Uninstall command: ${[result.toolBin, ...result.uninstallArgs].join(" ")}`,
      "Remote contacted by OnPath: no",
      "Next steps:",
      ...result.nextSteps.map((step) => `- ${step}`),
      ""
    ].join("\n")
  );
}

function resolveMcpServerEntrypoint(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const currentDir = path.dirname(currentFile);
  const candidates = [
    path.resolve(currentDir, "..", "..", "mcp-server", "dist", "stdio.js"),
    path.resolve(currentDir, "..", "mcp-server", "dist", "stdio.js")
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  return found ?? candidates[0]!;
}

export function parseDuration(value: string): number {
  const match = /^(\d+)(ms|s|m|h)?$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }
  const amount = Number.parseInt(match[1]!, 10);
  const unit = match[2] ?? "ms";
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60_000,
    h: 3_600_000
  } satisfies Record<string, number>;
  return amount * multipliers[unit as keyof typeof multipliers];
}

function parseDaemonMode(value: unknown): DaemonMode {
  return value === "require" || value === "off" ? value : "auto";
}

function parseThreshold(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error("Threshold must be a positive integer.");
  }
  return parsed;
}

function resolveLocalDatabase(options: StatusCommandOptions): {
  cwd: string;
  dataDir: string;
  databasePath: string;
} {
  const cwd = resolveCwd(options.cwd);
  const dataDir = path.join(cwd, ".onpath");
  const databasePath = options.db
    ? path.resolve(options.db)
    : path.join(dataDir, "events.sqlite");
  return {
    cwd,
    dataDir: options.db ? path.dirname(databasePath) : dataDir,
    databasePath
  };
}

function redactEventForExport(event: OnPathEvent): unknown {
  const base = {
    id: event.id,
    sessionId: event.sessionId,
    type: event.type,
    source: event.source,
    occurredAt: event.occurredAt,
    version: event.version
  };

  switch (event.type) {
    case "session.started":
      return {
        ...base,
        payload: {
          cwdHash: redactPath(event.payload.cwd),
          commandHash: hashJson(event.payload.command),
          commandLength: event.payload.command.length,
          agentName: event.payload.agentName,
          adapterName: event.payload.adapterName,
          startedBy: event.payload.startedBy,
          configHash: event.payload.configHash
        }
      };
    case "command.started":
      return {
        ...base,
        payload: {
          commandHash: event.payload.commandHash,
          cwdHash: event.payload.cwd ? redactPath(event.payload.cwd) : undefined
        }
      };
    case "command.ended":
      return {
        ...base,
        payload: {
          commandHash: event.payload.commandHash,
          exitCode: event.payload.exitCode,
          durationMs: event.payload.durationMs,
          outputSignature: event.payload.outputSignature,
          failureExcerptHash: event.payload.failureExcerpt
            ? hashString(event.payload.failureExcerpt)
            : undefined
        }
      };
    case "terminal.output":
      return {
        ...base,
        payload: {
          stream: event.payload.stream,
          textHash: hashString(event.payload.text),
          redacted: event.payload.redacted,
          outputSignature: event.payload.outputSignature,
          excerptHash: event.payload.excerpt
            ? hashString(event.payload.excerpt)
            : undefined
        }
      };
    case "detector.finding":
      return {
        ...base,
        payload: {
          findingId: event.payload.findingId,
          detectorId: event.payload.detectorId,
          severity: event.payload.severity,
          confidence: event.payload.confidence,
          evidenceEventIdsHash: hashJson(event.payload.evidenceEventIds),
          titleHash: hashString(event.payload.title),
          summaryHash: hashString(event.payload.summary),
          recoveryPromptHash: event.payload.recoveryPrompt
            ? hashString(event.payload.recoveryPrompt)
            : undefined,
          repeatedCommandHash: event.payload.repeatedCommand
            ? hashString(event.payload.repeatedCommand)
            : undefined,
          failureExcerptHash: event.payload.failureExcerpt
            ? hashString(event.payload.failureExcerpt)
            : undefined,
          attempts: event.payload.attempts,
          elapsedMs: event.payload.elapsedMs,
          commandHash: event.payload.commandHash,
          outputSignature: event.payload.outputSignature,
          filePathHash: event.payload.filePathHash,
          fileChangeCount: event.payload.fileChangeCount,
          inferenceMode: event.payload.inferenceMode,
          remoteContacted: event.payload.remoteContacted
        }
      };
    case "policy.decision":
      return {
        ...base,
        payload: {
          decisionId: event.payload.decisionId,
          ruleId: event.payload.ruleId,
          detectorId: event.payload.detectorId,
          findingId: event.payload.findingId,
          action: event.payload.action,
          reasonHash: event.payload.reason
            ? hashString(event.payload.reason)
            : undefined,
          policySource: event.payload.policySource,
          severity: event.payload.severity,
          summaryHash: hashString(event.payload.summary),
          requireReason: event.payload.requireReason
        }
      };
    case "report.generated":
      return {
        ...base,
        payload: {
          pathHash: redactPath(event.payload.path),
          summaryHash: hashString(event.payload.summary)
        }
      };
    case "file.changed":
      return {
        ...base,
        payload: {
          filePathHash: event.payload.filePathHash,
          changeType: event.payload.changeType,
          contentHash: event.payload.contentHash,
          displayPathHash: event.payload.displayPath
            ? hashString(event.payload.displayPath)
            : undefined
        }
      };
    case "intervention.requested":
      return {
        ...base,
        payload: {
          mode: event.payload.mode,
          findingId: event.payload.findingId,
          messageHash: hashString(event.payload.message)
        }
      };
    default:
      return {
        ...base,
        payload: event.payload
      };
  }
}

type DeletedSessionMarker = {
  schemaVersion: 1;
  updatedAt: string;
  deletedSessions: Array<{
    sessionId: string;
    deletedAt: string;
  }>;
};

function writeDeletedSessionMarker(
  markerPath: string,
  sessionId: string
): void {
  const marker = readDeletedSessionMarker(markerPath);
  const existing = marker.deletedSessions.find(
    (entry) => entry.sessionId === sessionId
  );
  const deletedAt = new Date().toISOString();
  if (existing) {
    existing.deletedAt = deletedAt;
  } else {
    marker.deletedSessions.push({ sessionId, deletedAt });
  }
  marker.updatedAt = deletedAt;
  mkdirSync(path.dirname(markerPath), { recursive: true });
  writeFileSync(markerPath, `${JSON.stringify(marker, null, 2)}\n`, "utf8");
}

function readDeletedSessionIds(markerPath: string): string[] {
  return readDeletedSessionMarker(markerPath).deletedSessions.map(
    (entry) => entry.sessionId
  );
}

function readDeletedSessionMarker(markerPath: string): DeletedSessionMarker {
  if (!existsSync(markerPath)) {
    return {
      schemaVersion: 1,
      updatedAt: new Date(0).toISOString(),
      deletedSessions: []
    };
  }

  try {
    const parsed = JSON.parse(readFileSync(markerPath, "utf8")) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as DeletedSessionMarker).schemaVersion === 1 &&
      Array.isArray((parsed as DeletedSessionMarker).deletedSessions)
    ) {
      return parsed as DeletedSessionMarker;
    }
  } catch {
    return {
      schemaVersion: 1,
      updatedAt: new Date(0).toISOString(),
      deletedSessions: []
    };
  }

  return {
    schemaVersion: 1,
    updatedAt: new Date(0).toISOString(),
    deletedSessions: []
  };
}

function readCliPackageVersion(): string {
  try {
    const packageJson = require("../package.json") as { version?: unknown };
    return typeof packageJson.version === "string"
      ? packageJson.version
      : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function detectRuntimeMode(): "source-build" | "release-artifact" {
  const currentFile = fileURLToPath(import.meta.url);
  return currentFile.includes(`${path.sep}packages${path.sep}cli${path.sep}`)
    ? "source-build"
    : "release-artifact";
}

function currentOnPathBinaryPath(): string | undefined {
  const candidate = process.argv[1];
  if (!candidate) {
    return undefined;
  }
  try {
    return realpathSync(candidate);
  } catch {
    return path.resolve(candidate);
  }
}

function findExecutable(command: string): DoctorToolBinary {
  const explicitPath = path.isAbsolute(command) || command.includes(path.sep);
  if (explicitPath) {
    try {
      const resolved = realpathSync(command);
      const stats = statSync(resolved);
      if (stats.isFile()) {
        return {
          command,
          found: true,
          path: resolved,
          message: `${command} found at ${resolved}.`
        };
      }
    } catch {
      return {
        command,
        found: false,
        message: `${command} was not found; check the path or pass a different --tool-bin value.`
      };
    }
  }

  const result = spawnSync(
    process.platform === "win32" ? "where" : "which",
    [command],
    {
      encoding: "utf8"
    }
  );
  const foundPath = result.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find(Boolean);
  if (result.status === 0 && foundPath) {
    return {
      command,
      found: true,
      path: foundPath,
      message: `${command} found at ${foundPath}.`
    };
  }
  return {
    command,
    found: false,
    message: `${command} was not found on PATH; pass --tool-bin if it is installed elsewhere.`
  };
}

function inspectLocalDatabase(
  cwd: string,
  dataDir: string
): {
  path: string;
  exists: boolean;
  sessionCount: number;
  latestSession?: { id: string; status: string; startedAt: string };
  message: string;
} {
  const databasePath = path.join(dataDir, "events.sqlite");
  if (!existsSync(databasePath)) {
    return {
      path: databasePath,
      exists: false,
      sessionCount: 0,
      message:
        "No local events database yet. Run `onpath run -- <command>` first."
    };
  }

  const store = new EventStore({ databasePath });
  try {
    const sessions = store.listSessions(1);
    const latest = sessions[0];
    return {
      path: databasePath,
      exists: true,
      sessionCount: Number(
        (
          store.db.prepare("select count(*) as count from sessions").get() as {
            count: number;
          }
        ).count
      ),
      latestSession: latest
        ? {
            id: latest.id,
            status: latest.status,
            startedAt: latest.startedAt
          }
        : undefined,
      message: latest
        ? `Latest session ${latest.id} is ${latest.status}.`
        : `Database exists in ${cwd}, but no sessions are recorded yet.`
    };
  } finally {
    store.close();
  }
}

function defaultOnPathConfig(): OnPathConfigFile {
  return {
    schemaVersion: 1,
    threshold: 4,
    mode: "warn",
    fileWatch: true,
    redactPaths: true
  };
}

function resolveCwd(cwd?: string): string {
  return path.resolve(cwd ?? process.cwd());
}

function resolveConfigPath(options: ConfigCommandOptions): string {
  if (options.path) {
    return path.resolve(options.path);
  }
  return path.join(resolveCwd(options.cwd), DEFAULT_CONFIG_FILE);
}

type LoadedConfig =
  | {
      ok: true;
      exists: boolean;
      config: OnPathConfigFile;
    }
  | {
      ok: false;
      error: string;
    };

function loadConfigFile(configPath: string): LoadedConfig {
  if (!existsSync(configPath)) {
    return {
      ok: true,
      exists: false,
      config: defaultOnPathConfig()
    };
  }

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as unknown;
    if (!isConfigObject(parsed)) {
      return {
        ok: false,
        error: `Invalid OnPath config at ${configPath}.`
      };
    }

    return {
      ok: true,
      exists: true,
      config: {
        ...defaultOnPathConfig(),
        ...parsed
      }
    };
  } catch (error) {
    return {
      ok: false,
      error: `Unable to read OnPath config at ${configPath}: ${String(error)}`
    };
  }
}

function isConfigObject(value: unknown): value is Partial<OnPathConfigFile> {
  if (!value || typeof value !== "object") {
    return false;
  }
  const config = value as Record<string, unknown>;
  if (config.schemaVersion !== 1) {
    return false;
  }
  if (
    config.threshold !== undefined &&
    (!Number.isInteger(config.threshold) || Number(config.threshold) < 1)
  ) {
    return false;
  }
  if (
    config.mode !== undefined &&
    config.mode !== "warn" &&
    config.mode !== "pause" &&
    config.mode !== "block"
  ) {
    return false;
  }
  if (config.fileWatch !== undefined && typeof config.fileWatch !== "boolean") {
    return false;
  }
  if (
    config.redactPaths !== undefined &&
    typeof config.redactPaths !== "boolean"
  ) {
    return false;
  }
  if (
    config.timeBudget !== undefined &&
    typeof config.timeBudget !== "string"
  ) {
    return false;
  }
  return true;
}

type DatabaseStatus = {
  sessions: {
    total: number;
    running: number;
    completed: number;
    failed: number;
    crashed: number;
  };
  findings: {
    total: number;
  };
  latestSession?: {
    id: string;
    startedAt: string;
    status: string;
  };
};

type ActiveSessionStatus = {
  schemaVersion: 1;
  remoteContacted: false;
  sessions: Array<{
    id: string;
    startedAt: string;
    cwdHash: string;
    commandHash: string;
    adapterName: string;
    findingCount: number;
    latestIntervention?: {
      findingId: string;
      state: "requested" | "resolved";
      mode?: string;
      resolution?: string;
      messageHash?: string;
      occurredAt: string;
    };
  }>;
};

function emptyDatabaseStatus(): DatabaseStatus {
  return {
    sessions: {
      total: 0,
      running: 0,
      completed: 0,
      failed: 0,
      crashed: 0
    },
    findings: {
      total: 0
    }
  };
}

function readActiveSessionStatus(databasePath: string): ActiveSessionStatus {
  if (!existsSync(databasePath)) {
    return {
      schemaVersion: 1,
      remoteContacted: false,
      sessions: []
    };
  }

  const store = new EventStore({ databasePath });
  try {
    const rows = store.db
      .prepare(
        `select
          sessions.id,
          sessions.started_at,
          sessions.cwd,
          sessions.command_json,
          sessions.adapter_name,
          (select count(*) from findings where findings.session_id = sessions.id) as finding_count
        from sessions
        where sessions.status = 'running'
        order by sessions.started_at desc`
      )
      .all() as Array<{
      id: string;
      started_at: string;
      cwd: string;
      command_json: string;
      adapter_name: string;
      finding_count: number;
    }>;

    return {
      schemaVersion: 1,
      remoteContacted: false,
      sessions: rows.map((row) => ({
        id: row.id,
        startedAt: row.started_at,
        cwdHash: redactPath(row.cwd),
        commandHash: hashJson(JSON.parse(row.command_json) as unknown),
        adapterName: row.adapter_name,
        findingCount: row.finding_count,
        latestIntervention: latestInterventionForSession(store, row.id)
      }))
    };
  } finally {
    store.close();
  }
}

function latestInterventionForSession(
  store: EventStore,
  sessionId: string
): ActiveSessionStatus["sessions"][number]["latestIntervention"] {
  const events = store.listEvents(sessionId);
  const intervention = events
    .filter(
      (
        event
      ): event is Extract<
        OnPathEvent,
        { type: "intervention.requested" | "intervention.resolved" }
      > =>
        event.type === "intervention.requested" ||
        event.type === "intervention.resolved"
    )
    .at(-1);
  if (!intervention) {
    return undefined;
  }
  if (intervention.type === "intervention.requested") {
    return {
      findingId: intervention.payload.findingId,
      state: "requested",
      mode: intervention.payload.mode,
      messageHash: hashString(intervention.payload.message),
      occurredAt: intervention.occurredAt
    };
  }
  return {
    findingId: intervention.payload.findingId,
    state: "resolved",
    resolution: intervention.payload.resolution,
    occurredAt: intervention.occurredAt
  };
}

function readDatabaseStatus(databasePath: string): DatabaseStatus {
  if (!existsSync(databasePath)) {
    return emptyDatabaseStatus();
  }

  const store = new EventStore({ databasePath });
  try {
    const sessionRows = store.db
      .prepare("select status, count(*) as count from sessions group by status")
      .all() as Array<{ status: string; count: number }>;
    const findings = store.db
      .prepare("select count(*) as count from findings")
      .get() as { count: number };
    const latest = store.db
      .prepare(
        "select id, started_at, status from sessions order by started_at desc limit 1"
      )
      .get() as
      | {
          id: string;
          started_at: string;
          status: string;
        }
      | undefined;
    const status = emptyDatabaseStatus();
    for (const row of sessionRows) {
      status.sessions.total += row.count;
      if (row.status === "running") {
        status.sessions.running = row.count;
      } else if (row.status === "completed") {
        status.sessions.completed = row.count;
      } else if (row.status === "failed") {
        status.sessions.failed = row.count;
      } else if (row.status === "crashed") {
        status.sessions.crashed = row.count;
      }
    }
    status.findings.total = findings.count;
    if (latest) {
      status.latestSession = {
        id: latest.id,
        startedAt: latest.started_at,
        status: latest.status
      };
    }
    return status;
  } finally {
    store.close();
  }
}

function latestSessionId(store: EventStore): string | undefined {
  const row = store.db
    .prepare("select id from sessions order by started_at desc limit 1")
    .get() as { id: string } | undefined;
  return row?.id;
}

type RecoveryPromptTarget =
  | {
      ok: true;
      session: SessionRecord;
      finding: StoredFinding;
      prompt: string;
      promptHash: string;
      framedFor: string;
    }
  | {
      ok: false;
      message: string;
    };

function selectRecoveryPrompt(
  store: EventStore,
  options: Pick<RecoveryCommandOptions, "session" | "finding" | "latest">
): RecoveryPromptTarget {
  const sessionId =
    options.latest === true || !options.session
      ? latestSessionIdWithRecoveryPrompt(store)
      : options.session;
  if (!sessionId) {
    return {
      ok: false,
      message: "No sessions with recovery prompts found."
    };
  }

  const session = store.getSession(sessionId);
  if (!session) {
    return {
      ok: false,
      message: `No session found for ${sessionId}.`
    };
  }

  const findings = store
    .listFindings(sessionId)
    .filter((finding) => Boolean(finding.recoveryPrompt));
  const finding = options.finding
    ? findings.find((candidate) => candidate.id === options.finding)
    : findings.at(-1);

  if (!finding) {
    return {
      ok: false,
      message: options.finding
        ? `No recovery prompt found for finding ${options.finding} in session ${sessionId}.`
        : `No recovery prompts found for session ${sessionId}.`
    };
  }

  const rawPrompt = finding.recoveryPrompt;
  if (!rawPrompt) {
    return {
      ok: false,
      message: `Finding ${finding.id} does not have a recovery prompt.`
    };
  }

  const framed = frameRecoveryPrompt(rawPrompt, session.adapterName);
  return {
    ok: true,
    session,
    finding,
    prompt: framed.prompt,
    promptHash: hashString(rawPrompt),
    framedFor: framed.framedFor
  };
}

function latestSessionIdWithRecoveryPrompt(
  store: EventStore
): string | undefined {
  const row = store.db
    .prepare(
      `select sessions.id
       from sessions
       join findings on findings.session_id = sessions.id
       where findings.recovery_prompt is not null
       order by sessions.started_at desc, findings.created_at desc
       limit 1`
    )
    .get() as { id: string } | undefined;
  return row?.id;
}

function frameRecoveryPrompt(
  prompt: string,
  adapterName: string
): { prompt: string; framedFor: string } {
  if (adapterName === "codex-cli") {
    return {
      framedFor: "codex",
      prompt: [
        "Use this OnPath recovery prompt to get unstuck:",
        "",
        prompt,
        "",
        "Before continuing, state the failed assumption, inspect the evidence, and propose the smallest next change."
      ].join("\n")
    };
  }

  if (adapterName === "claude-code") {
    return {
      framedFor: "claude",
      prompt: [
        "Claude, use this OnPath recovery prompt before making another edit:",
        "",
        prompt,
        "",
        "Summarize the loop, identify what has not changed, then choose one verifiable next step."
      ].join("\n")
    };
  }

  return {
    framedFor: "generic",
    prompt: [
      "Use this OnPath recovery prompt before continuing:",
      "",
      prompt,
      "",
      "Avoid repeating the same failed action. Name the next evidence-backed step first."
    ].join("\n")
  };
}

function recoveryResultJson(
  target: Extract<RecoveryPromptTarget, { ok: true }>
) {
  return {
    schemaVersion: 1,
    sessionId: target.session.id,
    findingId: target.finding.id,
    detectorId: target.finding.detectorId,
    severity: target.finding.severity,
    createdAt: target.finding.createdAt,
    adapterName: target.session.adapterName,
    framedFor: target.framedFor,
    promptHash: target.promptHash,
    rawIncluded: true,
    localOnly: true,
    remoteContacted: false,
    prompt: target.prompt
  };
}

function renderRecoveryPrompt(
  target: Extract<RecoveryPromptTarget, { ok: true }>
): string {
  return [
    `OnPath recovery prompt for ${target.finding.detectorId}`,
    `Session: ${target.session.id}`,
    `Finding: ${target.finding.id}`,
    `Agent: ${target.framedFor}`,
    "Remote contacted: no",
    "Raw prompt scope: local only",
    "",
    target.prompt,
    ""
  ].join("\n");
}

function writeClipboard(text: string): ClipboardWriteResult {
  if (process.platform === "darwin") {
    return runClipboardCommand("pbcopy", [], text);
  }

  if (process.platform === "linux") {
    for (const candidate of [
      { tool: "wl-copy", args: [] },
      { tool: "xclip", args: ["-selection", "clipboard"] },
      { tool: "xsel", args: ["--clipboard", "--input"] }
    ]) {
      const result = runClipboardCommand(candidate.tool, candidate.args, text);
      if (result.ok) {
        return result;
      }
    }
    return {
      ok: false,
      message: "No supported clipboard tool found (wl-copy, xclip, or xsel)."
    };
  }

  return {
    ok: false,
    message: `Clipboard copy is not supported on ${process.platform}.`
  };
}

function runClipboardCommand(
  tool: string,
  args: string[],
  text: string
): ClipboardWriteResult {
  const result = spawnSync(tool, args, {
    input: text,
    encoding: "utf8",
    stdio: ["pipe", "ignore", "pipe"]
  });
  if (result.status === 0) {
    return { ok: true, tool };
  }
  if (
    result.error &&
    "code" in result.error &&
    result.error.code === "ENOENT"
  ) {
    return {
      ok: false,
      tool,
      message: `${tool} not found`
    };
  }
  return {
    ok: false,
    tool,
    message:
      typeof result.stderr === "string" && result.stderr.trim()
        ? result.stderr.trim()
        : `${tool} exited with status ${result.status ?? "unknown"}`
  };
}

type DoctorCheck = {
  name: string;
  status: "pass" | "warn" | "fail";
  message: string;
};

function checkNodeVersion(): DoctorCheck {
  const major = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
  return {
    name: "node",
    status: major >= 22 ? "pass" : "fail",
    message: `Node ${process.versions.node} detected; OnPath expects >=22.`
  };
}

function checkDirectory(cwd: string): DoctorCheck {
  try {
    const stats = statSync(cwd);
    return {
      name: "cwd",
      status: stats.isDirectory() ? "pass" : "fail",
      message: stats.isDirectory()
        ? "Project directory is readable."
        : "Configured cwd is not a directory."
    };
  } catch (error) {
    return {
      name: "cwd",
      status: "fail",
      message: `Project directory is unavailable: ${String(error)}`
    };
  }
}

function checkDataDirectoryWritable(dataDir: string): DoctorCheck {
  const probe = path.join(dataDir, ".doctor-write-test");
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(probe, "ok\n", "utf8");
    unlinkIfExists(probe);
    return {
      name: "data-directory",
      status: "pass",
      message: ".onpath is writable."
    };
  } catch (error) {
    return {
      name: "data-directory",
      status: "fail",
      message: `.onpath is not writable: ${String(error)}`
    };
  }
}

function checkSqlite(dataDir: string): DoctorCheck {
  const databasePath = path.join(dataDir, "doctor.sqlite");
  try {
    const store = new EventStore({ databasePath });
    store.close();
    unlinkIfExists(databasePath);
    unlinkIfExists(`${databasePath}-shm`);
    unlinkIfExists(`${databasePath}-wal`);
    return {
      name: "sqlite",
      status: "pass",
      message: "SQLite event store can initialize."
    };
  } catch (error) {
    return {
      name: "sqlite",
      status: "fail",
      message: `SQLite event store failed: ${String(error)}`
    };
  }
}

function checkPtyDependency(): DoctorCheck {
  try {
    require("node-pty");
    return {
      name: "pty",
      status: "pass",
      message: "PTY dependency is available."
    };
  } catch {
    return {
      name: "pty",
      status: "warn",
      message: "PTY dependency is unavailable; direct process fallback is used."
    };
  }
}

function checkInteractivePauseSupport(): DoctorCheck {
  const isTty = process.stdin.isTTY === true;
  return {
    name: "interactive-pause",
    status: isTty ? "pass" : "warn",
    message: isTty
      ? "Interactive pause prompts are supported in this terminal."
      : "Current stdin is not a TTY; pause will continue non-interactively unless run from an interactive terminal."
  };
}

function checkClipboardSupport(): DoctorCheck {
  const candidates =
    process.platform === "darwin"
      ? ["pbcopy"]
      : process.platform === "win32"
        ? []
        : ["wl-copy", "xclip", "xsel"];
  const found = candidates.map(findExecutable).find((binary) => binary.found);
  if (found) {
    return {
      name: "clipboard",
      status: "pass",
      message: `Clipboard command ${found.command} is available for local recovery copy.`
    };
  }
  return {
    name: "clipboard",
    status: "warn",
    message:
      process.platform === "win32"
        ? "Clipboard recovery copy is postponed on Windows."
        : `No clipboard command found (${candidates.join(", ")}); use \`onpath recovery show\` as a fallback.`
  };
}

function checkSourceBuildBoundary(): DoctorCheck {
  return {
    name: "local-first",
    status: "pass",
    message: "Source build checks did not contact remote services."
  };
}

function unlinkIfExists(filePath: string): boolean {
  try {
    if (existsSync(filePath)) {
      unlinkSync(filePath);
      return true;
    }
  } catch {
    // Best-effort cleanup only.
  }
  return false;
}

function resolveLicenseOptions(
  options: Record<string, unknown>
): LicenseCommandOptions {
  return {
    token: typeof options.token === "string" ? options.token : undefined,
    store: typeof options.store === "string" ? options.store : undefined,
    json: options.json === true
  };
}

function resolveLocalOptions(
  options: Record<string, unknown>
): LocalCommandOptions {
  return {
    cwd:
      typeof options.cwd === "string" ? path.resolve(options.cwd) : undefined,
    json: options.json === true
  };
}

function resolveDaemonOptions(
  options: Record<string, unknown>
): DaemonCommandOptions {
  return {
    ...resolveLocalOptions(options),
    foreground: options.foreground === true
  };
}

function resolveStatusOptions(
  options: Record<string, unknown>
): StatusCommandOptions {
  return {
    ...resolveLocalOptions(options),
    db: typeof options.db === "string" ? path.resolve(options.db) : undefined,
    active: options.active === true
  };
}

function resolveReportOptions(
  session: string | undefined,
  options: Record<string, unknown>
): ReportCommandOptions {
  return {
    ...resolveStatusOptions(options),
    session,
    output:
      typeof options.output === "string"
        ? path.resolve(options.output)
        : undefined,
    redactPaths: options.redactPaths !== false,
    includeRawLocalData: options.includeRawLocalData === true
  };
}

function resolveRecoveryOptions(
  action: RecoveryCommandAction,
  options: Record<string, unknown>
): RecoveryCommandOptions {
  return {
    ...resolveStatusOptions(options),
    action,
    session: typeof options.session === "string" ? options.session : undefined,
    finding: typeof options.finding === "string" ? options.finding : undefined,
    latest: options.latest === true,
    output:
      typeof options.output === "string"
        ? path.resolve(options.output)
        : undefined
  };
}

function resolveDataOptions(
  options: Record<string, unknown>
): DataCommandOptions {
  return {
    ...resolveStatusOptions(options),
    session: typeof options.session === "string" ? options.session : undefined,
    output:
      typeof options.output === "string"
        ? path.resolve(options.output)
        : undefined,
    limit: typeof options.limit === "number" ? options.limit : undefined
  };
}

function resolveConfigOptions(
  options: Record<string, unknown>
): ConfigCommandOptions {
  return {
    ...resolveLocalOptions(options),
    path:
      typeof options.path === "string" ? path.resolve(options.path) : undefined,
    force: options.force === true
  };
}

function resolveSyncOptions(
  options: Record<string, unknown>
): SyncCommandOptions {
  return {
    db: typeof options.db === "string" ? path.resolve(options.db) : undefined,
    session: typeof options.session === "string" ? options.session : undefined,
    queue:
      typeof options.queue === "string"
        ? path.resolve(options.queue)
        : undefined,
    connection:
      typeof options.connection === "string"
        ? path.resolve(options.connection)
        : undefined,
    origin: typeof options.origin === "string" ? options.origin : undefined,
    org: typeof options.org === "string" ? options.org : undefined,
    workspace:
      typeof options.workspace === "string" ? options.workspace : undefined,
    token: typeof options.token === "string" ? options.token : undefined,
    store:
      typeof options.store === "string"
        ? path.resolve(options.store)
        : undefined,
    dryRun: options.dryRun === true,
    maxBatchSize:
      typeof options.maxBatchSize === "number"
        ? options.maxBatchSize
        : undefined,
    json: options.json === true
  };
}

function resolveDashboardConnectOptions(
  options: Record<string, unknown>
): DashboardConnectCommandOptions {
  return {
    org: typeof options.org === "string" ? options.org : undefined,
    workspace:
      typeof options.workspace === "string" ? options.workspace : undefined,
    origin: typeof options.origin === "string" ? options.origin : undefined,
    token: typeof options.token === "string" ? options.token : undefined,
    store:
      typeof options.store === "string"
        ? path.resolve(options.store)
        : undefined,
    connection:
      typeof options.connection === "string"
        ? path.resolve(options.connection)
        : undefined,
    json: options.json === true
  };
}

function resolveDashboardPolicyPullOptions(
  options: Record<string, unknown>
): DashboardPolicyPullCommandOptions {
  return {
    ...resolveSyncOptions(options),
    cwd:
      typeof options.cwd === "string" ? path.resolve(options.cwd) : undefined,
    output:
      typeof options.output === "string"
        ? path.resolve(options.output)
        : undefined,
    json: options.json === true
  };
}

function resolveDashboardPolicyStatusOptions(
  options: Record<string, unknown>
): DashboardPolicyStatusCommandOptions {
  return {
    ...resolveLocalOptions(options),
    policy:
      typeof options.policy === "string"
        ? path.resolve(options.policy)
        : undefined
  };
}

function resolveDashboardSessionHashOptions(
  options: Record<string, unknown>
): DashboardSessionHashCommandOptions {
  return {
    token: typeof options.token === "string" ? options.token : undefined,
    subject: typeof options.subject === "string" ? options.subject : undefined,
    org: typeof options.org === "string" ? options.org : undefined,
    workspace:
      typeof options.workspace === "string" ? options.workspace : undefined,
    role: typeof options.role === "string" ? options.role : undefined,
    json: options.json === true
  };
}

function normalizeDashboardSessionRole(
  role: string
): DashboardSessionRole | undefined {
  if (
    role === "owner" ||
    role === "admin" ||
    role === "member" ||
    role === "viewer" ||
    role === "support"
  ) {
    return role;
  }
  return undefined;
}

function resolveCloudOptions(
  options: Record<string, unknown>
): CloudCommandOptions {
  return {
    store:
      typeof options.store === "string"
        ? path.resolve(options.store)
        : undefined,
    json: options.json === true
  };
}

function resolveMcpInstallOptions(
  tool: string,
  options: Record<string, unknown>
): McpInstallCommandOptions {
  if (tool !== "codex" && tool !== "claude" && tool !== "cursor") {
    throw new Error("MCP install tool must be codex, claude, or cursor.");
  }
  const scope = typeof options.scope === "string" ? options.scope : undefined;
  if (
    scope &&
    !(scope === "local" || scope === "project" || scope === "user")
  ) {
    throw new Error("MCP install scope must be local, project, or user.");
  }
  return {
    tool,
    workspace:
      typeof options.workspace === "string"
        ? path.resolve(options.workspace)
        : process.cwd(),
    name: typeof options.name === "string" ? options.name : "onpath",
    scope,
    toolBin: typeof options.toolBin === "string" ? options.toolBin : undefined,
    force: options.force === true,
    print: options.print === true,
    json: options.json === true
  };
}

function resolveMcpUninstallOptions(
  tool: string,
  options: Record<string, unknown>
): McpUninstallCommandOptions {
  if (tool !== "codex" && tool !== "claude" && tool !== "cursor") {
    throw new Error("MCP uninstall tool must be codex, claude, or cursor.");
  }
  const scope = typeof options.scope === "string" ? options.scope : undefined;
  if (
    scope &&
    !(scope === "local" || scope === "project" || scope === "user")
  ) {
    throw new Error("MCP uninstall scope must be local, project, or user.");
  }
  return {
    tool,
    workspace:
      typeof options.workspace === "string"
        ? path.resolve(options.workspace)
        : process.cwd(),
    name: typeof options.name === "string" ? options.name : "onpath",
    scope,
    toolBin: typeof options.toolBin === "string" ? options.toolBin : undefined,
    print: options.print === true,
    json: options.json === true
  };
}

function resolveIdeOptions(
  options: Record<string, unknown>
): IdeCommandOptions {
  return {
    db: typeof options.db === "string" ? path.resolve(options.db) : undefined,
    session: typeof options.session === "string" ? options.session : undefined,
    reportText: options.reportText === true,
    localReportPath: options.localReportPath === true,
    json: options.json === true
  };
}

function resolveAnalyticsOptions(
  options: Record<string, unknown>
): AnalyticsCommandOptions {
  const deleteSession = options.deleteSession;
  return {
    queue:
      typeof options.queue === "string"
        ? path.resolve(options.queue)
        : undefined,
    privacyThreshold:
      typeof options.privacyThreshold === "number"
        ? options.privacyThreshold
        : undefined,
    retentionDays:
      typeof options.retentionDays === "number"
        ? options.retentionDays
        : undefined,
    deleteSession: Array.isArray(deleteSession)
      ? deleteSession.filter((item): item is string => typeof item === "string")
      : undefined,
    deletedSessions:
      typeof options.deletedSessions === "string"
        ? path.resolve(options.deletedSessions)
        : undefined,
    json: options.json === true
  };
}

function resolveSupportBundleOptions(
  options: Record<string, unknown>
): SupportBundleCommandOptions {
  return {
    ...resolveStatusOptions(options),
    output:
      typeof options.output === "string"
        ? path.resolve(options.output)
        : undefined,
    limit: typeof options.limit === "number" ? options.limit : undefined,
    redacted: options.redacted !== false
  };
}

function resolveSupportUploadOptions(
  options: Record<string, unknown>
): SupportUploadCommandOptions {
  return {
    bundle:
      typeof options.bundle === "string"
        ? path.resolve(options.bundle)
        : undefined,
    session: typeof options.session === "string" ? options.session : undefined,
    reason: typeof options.reason === "string" ? options.reason : undefined,
    connection:
      typeof options.connection === "string"
        ? path.resolve(options.connection)
        : undefined,
    origin: typeof options.origin === "string" ? options.origin : undefined,
    org: typeof options.org === "string" ? options.org : undefined,
    workspace:
      typeof options.workspace === "string" ? options.workspace : undefined,
    token: typeof options.token === "string" ? options.token : undefined,
    store:
      typeof options.store === "string"
        ? path.resolve(options.store)
        : undefined,
    dryRun: options.dryRun === true,
    json: options.json === true
  };
}

function metricText(metric: { count: number; suppressed: boolean }): string {
  return metric.suppressed ? "suppressed" : String(metric.count);
}

function metricListText(
  metrics: Array<{ key: string; count: number; suppressed: boolean }>
): string {
  if (metrics.length === 0) {
    return "none";
  }
  return metrics
    .map((metric) => `${metric.key}=${metricText(metric)}`)
    .join(", ");
}

function requireSyncSessionOptions(
  options: SyncCommandOptions,
  io: OnPathIo
): { db: string; session: string } | undefined {
  if (!options.db) {
    io.stderr.write("Missing --db.\n");
    return undefined;
  }
  if (!options.session) {
    io.stderr.write("Missing --session.\n");
    return undefined;
  }
  return {
    db: options.db,
    session: options.session
  };
}

function writeLicenseStatus(
  status: LicenseStatus,
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(`${JSON.stringify(status)}\n`);
    return;
  }

  io.stdout.write(
    [
      `License status: ${status.state}`,
      `Token store: ${status.tokenPath}`,
      status.tokenHash ? `Token hash: ${status.tokenHash}` : undefined,
      "Source build: local monitoring does not require a token.",
      "Offline: no entitlement service was contacted.",
      status.message,
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
}

function dashboardConnectionPath(connectionPath?: string): string {
  if (connectionPath) {
    return path.resolve(connectionPath);
  }
  const configHome =
    process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config");
  return path.join(configHome, "onpath", "dashboard.json");
}

function defaultTeamPolicyPath(cwd: string): string {
  return path.join(path.resolve(cwd), ".onpath", DEFAULT_TEAM_POLICY_FILE);
}

function defaultTeamPolicyEnrollmentPath(cwd: string): string {
  return path.join(
    path.resolve(cwd),
    ".onpath",
    DEFAULT_TEAM_POLICY_ENROLLMENT_FILE
  );
}

function writeTeamPolicyEnrollment(
  cwd: string,
  input: Omit<
    TeamPolicyEnrollmentRecord,
    "schemaVersion" | "source" | "remoteContacted"
  >
): { enrollmentPath: string; record: TeamPolicyEnrollmentRecord } {
  const enrollmentPath = defaultTeamPolicyEnrollmentPath(cwd);
  const record: TeamPolicyEnrollmentRecord = {
    schemaVersion: 1,
    source: "hosted-dashboard",
    ...input,
    remoteContacted: true
  };
  mkdirSync(path.dirname(enrollmentPath), { recursive: true });
  writeFileSync(enrollmentPath, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600
  });
  return { enrollmentPath, record };
}

function readLocalTeamPolicyStatus(
  cwd: string,
  policyPathOverride?: string
): LocalTeamPolicyStatus {
  const resolvedCwd = path.resolve(cwd);
  const policyPath = path.resolve(
    policyPathOverride ?? defaultTeamPolicyPath(resolvedCwd)
  );
  const enrollmentPath = defaultTeamPolicyEnrollmentPath(resolvedCwd);
  const base = {
    schemaVersion: 1 as const,
    policyPath,
    policyPathHash: redactPath(policyPath),
    enrollmentPath,
    enrollmentPathHash: redactPath(enrollmentPath),
    remoteContacted: false as const
  };

  if (!existsSync(policyPath)) {
    return {
      ...base,
      active: false,
      source: "missing",
      ruleCount: 0,
      message:
        "No local team policy is enrolled. Run `onpath dashboard policy pull` after connecting a workspace."
    };
  }

  let policy: OnPathPolicy;
  try {
    policy = validatePolicy(JSON.parse(readFileSync(policyPath, "utf8")));
  } catch (error) {
    return {
      ...base,
      active: false,
      source: "invalid",
      ruleCount: 0,
      message: `Local team policy is invalid: ${String(error)}`
    };
  }

  const policyHash = hashJson(policy);
  const enrollment = readTeamPolicyEnrollment(enrollmentPath, policyPath);
  if (enrollment && enrollment.policyHash === policyHash) {
    return {
      ...base,
      active: true,
      source: "hosted-dashboard",
      policyHash,
      ruleCount: policy.rules.length,
      pulledAt: enrollment.pulledAt,
      orgId: enrollment.orgId,
      workspaceId: enrollment.workspaceId,
      origin: enrollment.origin,
      message:
        "Hosted dashboard policy is enrolled locally and will be used by `onpath run` in this project."
    };
  }

  return {
    ...base,
    active: true,
    source: "local-file",
    policyHash,
    ruleCount: policy.rules.length,
    message: enrollment
      ? "Local team policy differs from its last hosted enrollment metadata."
      : "Local team policy file exists without hosted enrollment metadata."
  };
}

function readTeamPolicyEnrollment(
  enrollmentPath: string,
  expectedPolicyPath: string
): TeamPolicyEnrollmentRecord | undefined {
  if (!existsSync(enrollmentPath)) {
    return undefined;
  }
  try {
    const record = JSON.parse(
      readFileSync(enrollmentPath, "utf8")
    ) as Partial<TeamPolicyEnrollmentRecord>;
    if (
      record.schemaVersion !== 1 ||
      record.source !== "hosted-dashboard" ||
      typeof record.origin !== "string" ||
      typeof record.orgId !== "string" ||
      typeof record.workspaceId !== "string" ||
      typeof record.policyPath !== "string" ||
      path.resolve(record.policyPath) !== path.resolve(expectedPolicyPath) ||
      typeof record.policyHash !== "string" ||
      typeof record.ruleCount !== "number" ||
      typeof record.pulledAt !== "string" ||
      typeof record.tokenHash !== "string" ||
      record.remoteContacted !== true
    ) {
      return undefined;
    }
    return {
      schemaVersion: 1,
      source: "hosted-dashboard",
      origin: normalizeDashboardOrigin(record.origin),
      orgId: record.orgId,
      workspaceId: record.workspaceId,
      policyPath: path.resolve(record.policyPath),
      policyHash: record.policyHash,
      ruleCount: record.ruleCount,
      pulledAt: record.pulledAt,
      tokenHash: record.tokenHash,
      remoteContacted: true
    };
  } catch {
    return undefined;
  }
}

function writeDashboardConnection(
  connectionPath: string | undefined,
  connection: DashboardConnectionRecord
): string {
  const filePath = dashboardConnectionPath(connectionPath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(connection, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600
  });
  return filePath;
}

function readDashboardConnection(
  connectionPath?: string
): DashboardConnectionRecord | undefined {
  const filePath = dashboardConnectionPath(connectionPath);
  if (!existsSync(filePath)) {
    return undefined;
  }
  try {
    const record = JSON.parse(
      readFileSync(filePath, "utf8")
    ) as Partial<DashboardConnectionRecord>;
    if (
      record.schemaVersion !== 1 ||
      typeof record.origin !== "string" ||
      typeof record.orgId !== "string" ||
      typeof record.workspaceId !== "string" ||
      typeof record.tokenPath !== "string" ||
      typeof record.tokenHash !== "string" ||
      typeof record.connectedAt !== "string" ||
      record.remoteContacted !== false
    ) {
      return undefined;
    }
    return {
      schemaVersion: 1,
      origin: normalizeDashboardOrigin(record.origin),
      orgId: record.orgId,
      workspaceId: record.workspaceId,
      tokenPath: path.resolve(record.tokenPath),
      tokenHash: record.tokenHash,
      connectedAt: record.connectedAt,
      remoteContacted: false
    };
  } catch {
    return undefined;
  }
}

function normalizeDashboardOrigin(origin: string): string {
  const parsed = new URL(origin);
  if (parsed.protocol !== "https:") {
    throw new Error("Dashboard API origin must use https.");
  }
  parsed.pathname = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/$/u, "");
}

function dashboardAccountPolicyUrl(connection: DashboardConnectionRecord): URL {
  const url = new URL("/api/account/policy", connection.origin);
  url.searchParams.set("orgId", connection.orgId);
  url.searchParams.set("workspaceId", connection.workspaceId);
  return url;
}

function dashboardApiErrorMessage(body: unknown): string {
  if (typeof body !== "object" || body === null) {
    return "unknown dashboard error";
  }
  const record = body as Record<string, unknown>;
  if (typeof record.message === "string") {
    return record.message;
  }
  if (typeof record.error === "string") {
    return record.error;
  }
  return "unknown dashboard error";
}

type HostedPolicyRule = {
  id: string;
  detectorId: string;
  description?: string;
  action: PolicyAction;
  minAttempts: number;
  enabled: boolean;
  requireReason?: boolean;
};

function hostedPolicyBodyToOnPathPolicy(body: unknown): OnPathPolicy {
  if (typeof body !== "object" || body === null) {
    throw new Error("policy response is not an object");
  }
  const envelope = body as Record<string, unknown>;
  if (envelope.ok !== true) {
    throw new Error(dashboardApiErrorMessage(body));
  }
  const data = envelope.data;
  if (typeof data !== "object" || data === null) {
    throw new Error("policy response is missing data");
  }
  const rules = (data as Record<string, unknown>).rules;
  if (!Array.isArray(rules)) {
    throw new Error("policy response is missing rules");
  }

  return validatePolicy({
    schemaVersion: 1,
    rules: rules
      .map(hostedPolicyRuleFromUnknown)
      .filter((rule): rule is HostedPolicyRule => Boolean(rule))
      .map((rule) => ({
        id: rule.id,
        description: rule.description,
        when: {
          detectorId: rule.detectorId,
          minAttempts: rule.minAttempts
        },
        action: rule.action,
        requireReason: rule.requireReason
      }))
  });
}

function hostedPolicyRuleFromUnknown(value: unknown): HostedPolicyRule | null {
  if (typeof value !== "object" || value === null) {
    throw new Error("policy rule is not an object");
  }
  const record = value as Record<string, unknown>;
  const enabled = record.enabled !== false;
  if (!enabled) {
    return null;
  }
  const id = stringRecordField(record, "id");
  const detectorId =
    stringRecordField(record, "detectorId") ?? stringRecordField(record, "det");
  const rawAction = stringRecordField(record, "action");
  const action = parseHostedPolicyAction(rawAction);
  const minAttempts =
    numberRecordField(record, "minAttempts") ??
    numberRecordField(record, "threshold");
  if (!id || !detectorId || !action || minAttempts === undefined) {
    throw new Error(
      "policy rule is missing id, detectorId, action, or threshold"
    );
  }
  return {
    id,
    detectorId,
    description:
      stringRecordField(record, "description") ??
      stringRecordField(record, "desc"),
    action,
    minAttempts,
    enabled,
    requireReason:
      typeof record.requireReason === "boolean"
        ? record.requireReason
        : undefined
  };
}

function parseHostedPolicyAction(
  action: string | undefined
): PolicyAction | undefined {
  if (
    action === "warn" ||
    action === "pause" ||
    action === "block" ||
    action === "acknowledge" ||
    action === "bypass"
  ) {
    return action;
  }
  return undefined;
}

function stringRecordField(
  record: Record<string, unknown>,
  key: string
): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function numberRecordField(
  record: Record<string, unknown>,
  key: string
): number | undefined {
  const value = record[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return undefined;
  }
  return value;
}

function writeDashboardConnectResult(
  result: {
    ok: boolean;
    origin: string;
    orgId: string;
    workspaceId: string;
    token:
      | Pick<LicenseStatus, "state" | "tokenPath" | "tokenHash" | "message">
      | { state: "present"; tokenPath: string; tokenHash: string };
    connectionPath: string;
    remoteContacted: false;
  },
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(`${safeCloudResultJson(result)}\n`);
    return;
  }
  io.stdout.write(
    [
      result.ok
        ? "Dashboard connection stored."
        : "Dashboard connection was not stored.",
      `Origin: ${result.origin}`,
      `Workspace: ${result.orgId}/${result.workspaceId}`,
      `Connection file: ${result.connectionPath}`,
      `Token store: ${result.token.tokenPath}`,
      result.token.tokenHash
        ? `Token hash: ${result.token.tokenHash}`
        : undefined,
      "Remote contacted: no",
      result.ok
        ? "Use `onpath sync upload --dry-run` to inspect payloads before upload."
        : "Store a valid token with `onpath dashboard connect --token <token>`.",
      ""
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n")
  );
}

function writeDashboardPolicyPullResult(
  result: {
    ok: true;
    origin: string;
    orgId: string;
    workspaceId: string;
    policyPath: string;
    enrollmentPath: string;
    policyHash: string;
    ruleCount: number;
    tokenHash: string;
    remoteContacted: true;
  },
  json: boolean,
  io: OnPathIo
): void {
  if (json) {
    io.stdout.write(`${safeCloudResultJson(result)}\n`);
    return;
  }
  io.stdout.write(
    [
      "Hosted workspace policy synced.",
      `Origin: ${result.origin}`,
      `Workspace: ${result.orgId}/${result.workspaceId}`,
      `Policy file: ${result.policyPath}`,
      `Enrollment file: ${result.enrollmentPath}`,
      `Policy hash: ${result.policyHash}`,
      `Rules enrolled: ${result.ruleCount}`,
      `Token hash: ${result.tokenHash}`,
      "Remote contacted: yes",
      "Local runs now apply this policy automatically in this project.",
      ""
    ].join("\n")
  );
}

function isCliEntrypoint(): boolean {
  if (!process.argv[1]) {
    return false;
  }

  try {
    return (
      realpathSync(fileURLToPath(import.meta.url)) ===
      realpathSync(process.argv[1])
    );
  } catch {
    return false;
  }
}

if (isCliEntrypoint()) {
  await createProgram().parseAsync(process.argv);
}
