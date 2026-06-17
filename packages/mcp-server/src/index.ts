import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";
import {
  McpServer,
  ResourceTemplate
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type {
  CallToolResult,
  GetPromptResult,
  ReadResourceResult
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { hashJson, redactPath } from "@onpath/core";
import {
  type IdeFindingView,
  buildIdeSnapshot,
  createIdeCapabilityManifest
} from "@onpath/ide-extension";

export const MCP_BOUNDARY_VERSION = 1;

const toolNames = [
  "onpath_discover_projects",
  "onpath_get_current_session",
  "onpath_list_findings",
  "onpath_get_report",
  "onpath_get_recovery_prompt"
] as const;

const promptNames = [
  "onpath_recover_from_repeated_failure",
  "onpath_summarize_session"
] as const;

export const mcpToolNameSchema = z.enum(toolNames);
export const mcpPromptNameSchema = z.enum(promptNames);

export const mcpCapabilityManifestSchema = z
  .object({
    boundaryVersion: z.literal(MCP_BOUNDARY_VERSION),
    localOnly: z.literal(true),
    transport: z.literal("stdio"),
    readOnly: z.literal(true),
    offline: z.literal(true),
    remoteContacted: z.literal(false),
    tools: z.array(mcpToolNameSchema),
    resources: z.array(z.string().min(1)),
    prompts: z.array(mcpPromptNameSchema),
    prohibitedCapabilities: z.array(
      z.enum([
        "pty-write",
        "shell-execution",
        "remote-execution",
        "default-upload",
        "policy-mutation",
        "acknowledge-finding"
      ])
    )
  })
  .strict();

export const mcpToolDescriptorSchema = z
  .object({
    name: mcpToolNameSchema,
    description: z.string().min(1),
    readOnly: z.literal(true),
    mutatesState: z.literal(false),
    inputSchema: z.record(z.string(), z.unknown())
  })
  .strict();

export const mcpResourceDescriptorSchema = z
  .object({
    uri: z.string().min(1),
    description: z.string().min(1),
    mimeType: z.literal("application/json")
  })
  .strict();

export const mcpPromptDescriptorSchema = z
  .object({
    name: mcpPromptNameSchema,
    description: z.string().min(1),
    arguments: z.array(
      z
        .object({
          name: z.string().min(1),
          required: z.boolean()
        })
        .strict()
    )
  })
  .strict();

export const mcpToolCallResultSchema = z
  .object({
    toolName: mcpToolNameSchema,
    remoteContacted: z.literal(false),
    mutatesState: z.literal(false),
    content: z.unknown()
  })
  .strict();

export const mcpResourceReadResultSchema = z
  .object({
    uri: z.string().min(1),
    remoteContacted: z.literal(false),
    contents: z.array(
      z
        .object({
          uri: z.string().min(1),
          mimeType: z.literal("application/json"),
          text: z.string()
        })
        .strict()
    )
  })
  .strict();

export const mcpPromptResultSchema = z
  .object({
    name: mcpPromptNameSchema,
    remoteContacted: z.literal(false),
    messages: z.array(
      z
        .object({
          role: z.enum(["user", "assistant"]),
          content: z
            .object({
              type: z.literal("text"),
              text: z.string()
            })
            .strict()
        })
        .strict()
    )
  })
  .strict();

export type McpCapabilityManifest = z.infer<typeof mcpCapabilityManifestSchema>;
export type McpToolDescriptor = z.infer<typeof mcpToolDescriptorSchema>;
export type McpResourceDescriptor = z.infer<typeof mcpResourceDescriptorSchema>;
export type McpPromptDescriptor = z.infer<typeof mcpPromptDescriptorSchema>;
export type McpToolCallResult = z.infer<typeof mcpToolCallResultSchema>;
export type McpResourceReadResult = z.infer<typeof mcpResourceReadResultSchema>;
export type McpPromptResult = z.infer<typeof mcpPromptResultSchema>;

export type McpBoundaryOptions = {
  databasePath?: string;
  workspaceRoots?: string[];
  maxDiscoveryDepth?: number;
};

export type OnPathMcpServerOptions = McpBoundaryOptions & {
  name?: string;
  version?: string;
};

type SessionRow = {
  id: string;
  started_at: string;
  ended_at: string | null;
  cwd: string;
  command_json: string;
  adapter_name: string;
  status: string;
  finding_count: number;
  report_count: number;
};

type McpProjectDescriptor = {
  projectId: string;
  cwdHash: string;
  databasePathHash: string;
  sessionCount: number;
  findingCount: number;
  latestSession?: ReturnType<typeof sessionSummaryFromRow>;
  localPaths?: {
    cwd: string;
    databasePath: string;
  };
};

const toolArgumentsSchema = z
  .object({
    projectId: z.string().optional(),
    cwd: z.string().optional(),
    projectPath: z.string().optional(),
    databasePath: z.string().optional(),
    sessionId: z.string().optional(),
    findingId: z.string().optional(),
    includeText: z.boolean().optional(),
    includeLocalReportPath: z.boolean().optional(),
    includeLocalPaths: z.boolean().optional()
  })
  .strict();

export function createOnPathMcpServer(
  options: OnPathMcpServerOptions
): McpServer {
  const server = new McpServer({
    name: options.name ?? "onpath",
    version: options.version ?? "0.0.0"
  });
  registerOnPathMcpHandlers(server, options);
  return server;
}

export function registerOnPathMcpHandlers(
  server: McpServer,
  options: McpBoundaryOptions
): void {
  for (const tool of listMcpTools()) {
    server.registerTool(
      tool.name,
      {
        title: tool.name,
        description: tool.description,
        inputSchema: toolArgumentsSchema,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false
        }
      },
      (args) =>
        sdkToolResult(
          callMcpTool({
            boundary: options,
            toolName: tool.name,
            arguments: args
          })
        )
    );
  }

  server.registerResource(
    "onpath_sessions",
    "onpath://sessions",
    {
      title: "OnPath sessions",
      description: "Recent local OnPath sessions.",
      mimeType: "application/json"
    },
    (uri) =>
      sdkResourceResult(
        readMcpResource({
          boundary: options,
          uri: uri.toString()
        })
      )
  );

  server.registerResource(
    "onpath_session",
    new ResourceTemplate("onpath://sessions/{id}", {
      list: () => ({
        resources: listMcpResources(options).map((resource) => ({
          uri: resource.uri,
          name: resource.uri,
          description: resource.description,
          mimeType: resource.mimeType
        }))
      })
    }),
    {
      title: "OnPath session",
      description: "Local OnPath session metadata.",
      mimeType: "application/json"
    },
    (uri) =>
      sdkResourceResult(
        readMcpResource({
          boundary: options,
          uri: uri.toString()
        })
      )
  );

  server.registerResource(
    "onpath_session_findings",
    new ResourceTemplate("onpath://sessions/{id}/findings", {
      list: undefined
    }),
    {
      title: "OnPath session findings",
      description: "Findings for a local OnPath session.",
      mimeType: "application/json"
    },
    (uri) =>
      sdkResourceResult(
        readMcpResource({
          boundary: options,
          uri: uri.toString()
        })
      )
  );

  server.registerResource(
    "onpath_session_report",
    new ResourceTemplate("onpath://sessions/{id}/report", {
      list: undefined
    }),
    {
      title: "OnPath session report",
      description: "Report for a local OnPath session.",
      mimeType: "application/json"
    },
    (uri) =>
      sdkResourceResult(
        readMcpResource({
          boundary: options,
          uri: uri.toString()
        })
      )
  );

  for (const prompt of listMcpPrompts()) {
    server.registerPrompt(
      prompt.name,
      {
        title: prompt.name,
        description: prompt.description,
        argsSchema: {
          sessionId: z.string().optional(),
          findingId: z.string().optional()
        }
      },
      (args) =>
        sdkPromptResult(
          getMcpPrompt({
            boundary: options,
            name: prompt.name,
            arguments: args
          })
        )
    );
  }
}

export async function runOnPathMcpStdioServer(
  options: OnPathMcpServerOptions
): Promise<void> {
  const server = createOnPathMcpServer(options);
  await server.connect(new StdioServerTransport());
}

export function createMcpCapabilityManifest(): McpCapabilityManifest {
  const ideManifest = createIdeCapabilityManifest();
  return mcpCapabilityManifestSchema.parse({
    boundaryVersion: MCP_BOUNDARY_VERSION,
    localOnly: true,
    transport: "stdio",
    readOnly: true,
    offline: true,
    remoteContacted: false,
    tools: [...toolNames],
    resources: [
      "onpath://projects",
      "onpath://projects/{id}/sessions",
      "onpath://sessions",
      "onpath://sessions/{id}",
      "onpath://sessions/{id}/findings",
      "onpath://sessions/{id}/report"
    ],
    prompts: [...promptNames],
    prohibitedCapabilities: [
      ...ideManifest.prohibitedCapabilities,
      "acknowledge-finding"
    ]
  });
}

export function listMcpTools(): McpToolDescriptor[] {
  return [
    toolDescriptor(
      "onpath_discover_projects",
      "Discover local workspaces with OnPath event databases.",
      {
        type: "object",
        properties: {
          includeLocalPaths: { type: "boolean" }
        }
      }
    ),
    toolDescriptor(
      "onpath_get_current_session",
      "Return latest or selected local OnPath session metadata.",
      {
        type: "object",
        properties: {
          projectId: { type: "string" },
          cwd: { type: "string" },
          projectPath: { type: "string" },
          databasePath: { type: "string" },
          sessionId: { type: "string" }
        }
      }
    ),
    toolDescriptor(
      "onpath_list_findings",
      "Return local OnPath findings for a session.",
      {
        type: "object",
        properties: {
          projectId: { type: "string" },
          cwd: { type: "string" },
          projectPath: { type: "string" },
          databasePath: { type: "string" },
          sessionId: { type: "string" }
        }
      }
    ),
    toolDescriptor(
      "onpath_get_report",
      "Return local OnPath report metadata and optional report text.",
      {
        type: "object",
        properties: {
          projectId: { type: "string" },
          cwd: { type: "string" },
          projectPath: { type: "string" },
          databasePath: { type: "string" },
          sessionId: { type: "string" },
          includeText: { type: "boolean" },
          includeLocalReportPath: { type: "boolean" }
        }
      }
    ),
    toolDescriptor(
      "onpath_get_recovery_prompt",
      "Return the deterministic recovery prompt for a finding.",
      {
        type: "object",
        properties: {
          projectId: { type: "string" },
          cwd: { type: "string" },
          projectPath: { type: "string" },
          databasePath: { type: "string" },
          sessionId: { type: "string" },
          findingId: { type: "string" }
        },
        required: ["findingId"]
      }
    )
  ];
}

export function listMcpResources(
  options: McpBoundaryOptions
): McpResourceDescriptor[] {
  const projects = discoverOnPathProjects(options);
  const selection = resolveDatabaseSelection(options, {});
  const sessions = selection.databasePath
    ? listRecentSessions(selection.databasePath)
    : [];
  return [
    resourceDescriptor(
      "onpath://projects",
      "Discovered local OnPath projects."
    ),
    ...projects.map((project) =>
      resourceDescriptor(
        `onpath://projects/${project.projectId}/sessions`,
        `Recent local OnPath sessions for project ${project.projectId}.`
      )
    ),
    resourceDescriptor("onpath://sessions", "Recent local OnPath sessions."),
    ...sessions.flatMap((session) => [
      resourceDescriptor(
        `onpath://sessions/${session.id}`,
        `Local OnPath session ${session.id}.`
      ),
      resourceDescriptor(
        `onpath://sessions/${session.id}/findings`,
        `Findings for local OnPath session ${session.id}.`
      ),
      resourceDescriptor(
        `onpath://sessions/${session.id}/report`,
        `Report for local OnPath session ${session.id}.`
      )
    ])
  ];
}

export function listMcpPrompts(): McpPromptDescriptor[] {
  return [
    {
      name: "onpath_recover_from_repeated_failure",
      description:
        "Guide an agent to stop editing and analyze a repeated failure finding.",
      arguments: [
        { name: "sessionId", required: false },
        { name: "findingId", required: false }
      ]
    },
    {
      name: "onpath_summarize_session",
      description: "Summarize recent local OnPath findings and next steps.",
      arguments: [{ name: "sessionId", required: false }]
    }
  ].map((prompt) => mcpPromptDescriptorSchema.parse(prompt));
}

export function callMcpTool(input: {
  databasePath?: string;
  boundary?: McpBoundaryOptions;
  toolName: z.infer<typeof mcpToolNameSchema>;
  arguments?: Record<string, unknown>;
}): McpToolCallResult {
  const args = input.arguments ?? {};
  const toolName = mcpToolNameSchema.parse(input.toolName);
  const boundary = normalizeBoundaryInput(input);
  if (toolName === "onpath_discover_projects") {
    return mcpToolCallResultSchema.parse({
      toolName,
      remoteContacted: false,
      mutatesState: false,
      content: {
        projects: discoverOnPathProjects(boundary, {
          includeLocalPaths: args.includeLocalPaths === true
        })
      }
    });
  }

  const selection = resolveDatabaseSelection(boundary, args);
  if (!selection.databasePath || !existsSync(selection.databasePath)) {
    return mcpToolCallResultSchema.parse({
      toolName,
      remoteContacted: false,
      mutatesState: false,
      content: missingDatabaseContent(selection)
    });
  }

  const sessionId = resolveSessionId(selection.databasePath, args.sessionId);
  const snapshot = sessionId
    ? buildIdeSnapshot({
        databasePath: selection.databasePath,
        sessionId,
        includeReportText:
          toolName === "onpath_get_report" && args.includeText === true,
        includeLocalReportPath: args.includeLocalReportPath === true
      })
    : undefined;

  const content = (() => {
    if (toolName === "onpath_get_current_session") {
      return sessionId
        ? (snapshot?.session ?? sessionSummaryMissing(sessionId))
        : { status: "missing", message: "No local OnPath sessions found." };
    }
    if (toolName === "onpath_list_findings") {
      return {
        sessionId,
        findings: snapshot?.findings ?? []
      };
    }
    if (toolName === "onpath_get_report") {
      return {
        sessionId,
        reports: snapshot?.reports ?? []
      };
    }

    const findingId =
      typeof args.findingId === "string" ? args.findingId : undefined;
    if (!findingId) {
      return {
        status: "missing-finding",
        message: "onpath_get_recovery_prompt requires findingId."
      };
    }
    const finding = snapshot?.findings.find(
      (item) => item.findingId === findingId
    );
    return finding?.recoveryPrompt
      ? {
          findingId,
          recoveryPrompt: finding.recoveryPrompt
        }
      : {
          status: "missing-prompt",
          findingId,
          message: "No recovery prompt was found for this finding."
        };
  })();

  return mcpToolCallResultSchema.parse({
    toolName,
    remoteContacted: false,
    mutatesState: false,
    content
  });
}

export function readMcpResource(input: {
  databasePath?: string;
  boundary?: McpBoundaryOptions;
  uri: string;
}): McpResourceReadResult {
  const content = readResourceContent(normalizeBoundaryInput(input), input.uri);
  return mcpResourceReadResultSchema.parse({
    uri: input.uri,
    remoteContacted: false,
    contents: [
      {
        uri: input.uri,
        mimeType: "application/json",
        text: JSON.stringify(content, null, 2)
      }
    ]
  });
}

export function getMcpPrompt(input: {
  databasePath?: string;
  boundary?: McpBoundaryOptions;
  name: z.infer<typeof mcpPromptNameSchema>;
  arguments?: Record<string, unknown>;
}): McpPromptResult {
  const name = mcpPromptNameSchema.parse(input.name);
  const args = input.arguments ?? {};
  const boundary = normalizeBoundaryInput(input);
  const selection = resolveDatabaseSelection(boundary, args);
  const sessionId = selection.databasePath
    ? resolveSessionId(selection.databasePath, args.sessionId)
    : undefined;
  const snapshot = sessionId
    ? buildIdeSnapshot({
        databasePath: selection.databasePath!,
        sessionId
      })
    : undefined;

  const text =
    name === "onpath_recover_from_repeated_failure"
      ? repeatedFailurePrompt(snapshot?.findings ?? [], args.findingId)
      : summarizeSessionPrompt(sessionId, snapshot?.findings ?? []);

  return mcpPromptResultSchema.parse({
    name,
    remoteContacted: false,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text
        }
      }
    ]
  });
}

export function assertNoMcpMutationCapabilities(
  manifest: McpCapabilityManifest
): void {
  const forbiddenTools = new Set(["onpath_acknowledge_finding"]);
  for (const tool of manifest.tools) {
    if (forbiddenTools.has(tool)) {
      throw new Error(`MCP manifest exposes mutating tool ${tool}.`);
    }
  }
}

function sdkToolResult(result: McpToolCallResult): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            remoteContacted: result.remoteContacted,
            mutatesState: result.mutatesState,
            content: result.content
          },
          null,
          2
        )
      }
    ]
  };
}

function sdkResourceResult(result: McpResourceReadResult): ReadResourceResult {
  return {
    contents: result.contents.map((content) => ({
      uri: content.uri,
      mimeType: content.mimeType,
      text: content.text
    }))
  };
}

function sdkPromptResult(result: McpPromptResult): GetPromptResult {
  return {
    description: result.name,
    messages: result.messages
  };
}

function listRecentSessions(databasePath: string, limit = 20) {
  if (!existsSync(databasePath)) {
    return [];
  }

  const db = new Database(databasePath, {
    readonly: true,
    fileMustExist: true
  });
  try {
    const rows = db
      .prepare(
        `select
          s.*,
          count(distinct f.id) as finding_count,
          count(distinct r.id) as report_count
         from sessions s
         left join findings f on f.session_id = s.id
         left join reports r on r.session_id = s.id
         group by s.id
         order by s.started_at desc
         limit ?`
      )
      .all(limit) as SessionRow[];
    return rows.map(sessionSummaryFromRow);
  } finally {
    db.close();
  }
}

export function discoverOnPathProjects(
  options: McpBoundaryOptions,
  discoveryOptions: { includeLocalPaths?: boolean } = {}
): McpProjectDescriptor[] {
  const projects = new Map<string, McpProjectDescriptor>();

  if (options.databasePath && existsSync(options.databasePath)) {
    const cwd = path.resolve(path.dirname(options.databasePath), "..");
    projects.set(
      cwd,
      projectDescriptor(cwd, path.resolve(options.databasePath), {
        includeLocalPaths: discoveryOptions.includeLocalPaths === true
      })
    );
  }

  for (const root of normalizeWorkspaceRoots(options)) {
    for (const databasePath of discoverDatabasePaths(
      root,
      options.maxDiscoveryDepth ?? 4
    )) {
      const cwd = path.resolve(path.dirname(databasePath), "..");
      projects.set(
        cwd,
        projectDescriptor(cwd, databasePath, {
          includeLocalPaths: discoveryOptions.includeLocalPaths === true
        })
      );
    }
  }

  return [...projects.values()].sort((left, right) => {
    const leftStarted = left.latestSession?.startedAt ?? "";
    const rightStarted = right.latestSession?.startedAt ?? "";
    return rightStarted.localeCompare(leftStarted);
  });
}

function normalizeBoundaryInput(input: {
  databasePath?: string;
  boundary?: McpBoundaryOptions;
}): McpBoundaryOptions {
  return {
    ...(input.boundary ?? {}),
    databasePath: input.databasePath ?? input.boundary?.databasePath
  };
}

function normalizeWorkspaceRoots(options: McpBoundaryOptions): string[] {
  const roots =
    options.workspaceRoots && options.workspaceRoots.length > 0
      ? options.workspaceRoots
      : [process.cwd()];
  return [...new Set(roots.map((root) => path.resolve(root)))];
}

function discoverDatabasePaths(root: string, maxDepth: number): string[] {
  const databases: string[] = [];
  const visited = new Set<string>();

  visit(path.resolve(root), 0);
  return [...new Set(databases)];

  function visit(directory: string, depth: number): void {
    if (depth > maxDepth || visited.has(directory)) {
      return;
    }
    visited.add(directory);

    const directDatabasePath = path.join(directory, ".onpath", "events.sqlite");
    if (existsSync(directDatabasePath)) {
      databases.push(directDatabasePath);
    }

    let entries: string[];
    try {
      entries = readdirSync(directory);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (shouldSkipDiscoveryEntry(entry)) {
        continue;
      }
      const child = path.join(directory, entry);
      let childStat;
      try {
        childStat = statSync(child);
      } catch {
        continue;
      }
      if (childStat.isDirectory()) {
        visit(child, depth + 1);
      }
    }
  }
}

function shouldSkipDiscoveryEntry(entry: string): boolean {
  return new Set([
    ".onpath",
    ".git",
    ".hg",
    ".svn",
    ".next",
    ".turbo",
    ".cache",
    ".release",
    "node_modules",
    "dist",
    "build",
    "coverage"
  ]).has(entry);
}

function projectDescriptor(
  cwd: string,
  databasePath: string,
  options: { includeLocalPaths: boolean }
): McpProjectDescriptor {
  const sessions = listRecentSessions(databasePath);
  const findingCount = sessions.reduce(
    (total, session) => total + session.findingCount,
    0
  );
  return {
    projectId: projectIdForCwd(cwd),
    cwdHash: redactPath(cwd),
    databasePathHash: redactPath(databasePath),
    sessionCount: sessions.length,
    findingCount,
    latestSession: sessions[0],
    localPaths: options.includeLocalPaths
      ? {
          cwd,
          databasePath
        }
      : undefined
  };
}

function resolveDatabaseSelection(
  options: McpBoundaryOptions,
  args: Record<string, unknown>
): {
  databasePath?: string;
  reason: string;
  projectId?: string;
} {
  if (typeof args.databasePath === "string" && args.databasePath.length > 0) {
    return {
      databasePath: path.resolve(args.databasePath),
      reason: "argument:databasePath"
    };
  }

  const requestedCwd =
    typeof args.cwd === "string" && args.cwd.length > 0
      ? args.cwd
      : typeof args.projectPath === "string" && args.projectPath.length > 0
        ? args.projectPath
        : undefined;
  if (requestedCwd) {
    return {
      databasePath: resolveDatabasePathForCwd(requestedCwd),
      reason: "argument:cwd"
    };
  }

  const projects = discoverOnPathProjects(options);
  if (typeof args.projectId === "string" && args.projectId.length > 0) {
    const project = projects.find((item) => item.projectId === args.projectId);
    return {
      databasePath: project?.localPaths?.databasePath
        ? project.localPaths.databasePath
        : project
          ? resolveDatabasePathForProjectId(options, project.projectId)
          : undefined,
      reason: "argument:projectId",
      projectId: args.projectId
    };
  }

  if (options.databasePath) {
    return {
      databasePath: path.resolve(options.databasePath),
      reason: "boundary:databasePath"
    };
  }

  const latest = projects[0];
  return {
    databasePath: latest
      ? resolveDatabasePathForProjectId(options, latest.projectId)
      : undefined,
    reason: latest ? "discovery:latest-project" : "discovery:none",
    projectId: latest?.projectId
  };
}

function resolveDatabasePathForCwd(cwd: string): string {
  const resolved = path.resolve(cwd);
  return path.join(resolved, ".onpath", "events.sqlite");
}

function resolveDatabasePathForProjectId(
  options: McpBoundaryOptions,
  projectId: string
): string | undefined {
  for (const root of normalizeWorkspaceRoots(options)) {
    for (const databasePath of discoverDatabasePaths(
      root,
      options.maxDiscoveryDepth ?? 4
    )) {
      const cwd = path.resolve(path.dirname(databasePath), "..");
      if (projectIdForCwd(cwd) === projectId) {
        return databasePath;
      }
    }
  }
  if (options.databasePath) {
    const cwd = path.resolve(path.dirname(options.databasePath), "..");
    if (projectIdForCwd(cwd) === projectId) {
      return path.resolve(options.databasePath);
    }
  }
  return undefined;
}

function projectIdForCwd(cwd: string): string {
  return hashJson({ cwd: path.resolve(cwd) }).slice(0, 16);
}

function missingDatabaseContent(selection: {
  reason: string;
  projectId?: string;
}) {
  return {
    status: "missing-database",
    reason: selection.reason,
    projectId: selection.projectId,
    message:
      "No local OnPath events database was found. Run `onpath run -- <command>` in the project first, or pass projectId/cwd/databasePath."
  };
}

function resolveSessionId(
  databasePath: string,
  requested: unknown
): string | undefined {
  if (typeof requested === "string" && requested.length > 0) {
    return requested;
  }
  return listRecentSessions(databasePath, 1)[0]?.id;
}

function sessionSummaryFromRow(row: SessionRow) {
  return {
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    cwdHash: redactPath(row.cwd),
    commandHash: hashJson(JSON.parse(row.command_json) as unknown),
    adapterName: row.adapter_name,
    status: row.status,
    findingCount: row.finding_count,
    reportCount: row.report_count
  };
}

function sessionSummaryMissing(sessionId: string) {
  return {
    id: sessionId,
    status: "missing",
    message: "No local OnPath session was found for this ID."
  };
}

function readResourceContent(
  options: McpBoundaryOptions,
  uri: string
): unknown {
  const parsed = parseOnPathResourceUri(uri);
  if (parsed.kind === "projects") {
    return {
      projects: discoverOnPathProjects(options)
    };
  }
  if (parsed.kind === "projectSessions") {
    const databasePath = resolveDatabasePathForProjectId(
      options,
      parsed.projectId
    );
    return {
      projectId: parsed.projectId,
      sessions: databasePath ? listRecentSessions(databasePath) : []
    };
  }

  const selection = resolveDatabaseSelection(options, {});
  const databasePath = selection.databasePath;
  if (!databasePath || !existsSync(databasePath)) {
    return missingDatabaseContent(selection);
  }

  if (parsed.kind === "sessions") {
    return {
      sessions: listRecentSessions(databasePath)
    };
  }

  const snapshot = buildIdeSnapshot({
    databasePath,
    sessionId: parsed.sessionId,
    includeReportText: parsed.kind === "report"
  });

  if (parsed.kind === "session") {
    return snapshot.session;
  }
  if (parsed.kind === "findings") {
    return {
      sessionId: parsed.sessionId,
      findings: snapshot.findings
    };
  }
  return {
    sessionId: parsed.sessionId,
    reports: snapshot.reports
  };
}

function parseOnPathResourceUri(
  uri: string
):
  | { kind: "projects" }
  | { kind: "projectSessions"; projectId: string }
  | { kind: "sessions" }
  | { kind: "session"; sessionId: string }
  | { kind: "findings"; sessionId: string }
  | { kind: "report"; sessionId: string } {
  const projectsMatch = /^onpath:\/\/projects(?:\/([^/]+)\/sessions)?$/.exec(
    uri
  );
  if (projectsMatch) {
    const projectId = projectsMatch[1];
    return projectId
      ? { kind: "projectSessions", projectId }
      : { kind: "projects" };
  }

  const match =
    /^onpath:\/\/sessions(?:\/([^/]+)(?:\/(findings|report))?)?$/.exec(uri);
  if (!match) {
    throw new Error(`Unsupported OnPath MCP resource URI: ${uri}`);
  }
  const sessionId = match[1];
  const child = match[2];
  if (!sessionId) {
    return { kind: "sessions" };
  }
  if (child === "findings") {
    return { kind: "findings", sessionId };
  }
  if (child === "report") {
    return { kind: "report", sessionId };
  }
  return { kind: "session", sessionId };
}

function toolDescriptor(
  name: z.infer<typeof mcpToolNameSchema>,
  description: string,
  inputSchema: Record<string, unknown>
): McpToolDescriptor {
  return mcpToolDescriptorSchema.parse({
    name,
    description,
    readOnly: true,
    mutatesState: false,
    inputSchema
  });
}

function resourceDescriptor(
  uri: string,
  description: string
): McpResourceDescriptor {
  return mcpResourceDescriptorSchema.parse({
    uri,
    description,
    mimeType: "application/json"
  });
}

function repeatedFailurePrompt(
  findings: IdeFindingView[],
  requestedFindingId: unknown
): string {
  const finding =
    typeof requestedFindingId === "string"
      ? findings.find((item) => item.findingId === requestedFindingId)
      : (findings.find(
          (item) => item.detectorId === "repeated-failure-output"
        ) ?? findings[0]);

  if (!finding) {
    return [
      "No OnPath finding is available.",
      "Inspect the local session report before making another code change."
    ].join("\n");
  }

  return [
    "Stop editing and analyze the repeated failure before making another change.",
    `Finding: ${finding.title}`,
    `Summary: ${finding.summary}`,
    finding.recoveryPrompt
      ? `Recovery prompt:\n${finding.recoveryPrompt}`
      : "Name the exact evidence that must change before another attempt."
  ].join("\n");
}

function summarizeSessionPrompt(
  sessionId: string | undefined,
  findings: IdeFindingView[]
): string {
  if (!sessionId) {
    return "No local OnPath session is available. Summarize that no evidence was found.";
  }

  return [
    `Summarize OnPath session ${sessionId}.`,
    `Findings: ${findings.length}`,
    ...findings.map(
      (finding) =>
        `- ${finding.detectorId} (${finding.severity}): ${finding.summary}`
    ),
    "End with the smallest next verification step."
  ].join("\n");
}

export function readLocalReportText(reportPath: string): string {
  return readFileSync(path.resolve(reportPath), "utf8");
}
