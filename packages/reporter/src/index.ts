import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  type OnPathEvent,
  type DetectorFindingPayload,
  createEvent,
  displayDuration,
  hashJson,
  hashString,
  redactPath,
  redactSecrets,
  redactSensitiveText
} from "@onpath/core";

export type GenerateReportInput = {
  sessionId: string;
  cwd: string;
  command: string[];
  events: OnPathEvent[];
  findings: DetectorFindingPayload[];
  reportPath: string;
  startedAt: string;
  endedAt: string;
  exitCode: number | null;
  redactPaths?: boolean;
  includeRawLocalData?: boolean;
  source?: Extract<OnPathEvent["source"], "cli" | "daemon">;
};

export type GenerateReportResult = {
  path: string;
  markdown: string;
  event: OnPathEvent;
};

export async function generateMarkdownReport(
  input: GenerateReportInput
): Promise<GenerateReportResult> {
  const markdown = renderMarkdownReport(input);
  await mkdir(path.dirname(input.reportPath), { recursive: true });
  await writeFile(input.reportPath, markdown, "utf8");

  const event = createEvent({
    sessionId: input.sessionId,
    type: "report.generated",
    source: input.source ?? "cli",
    payload: {
      path: input.reportPath,
      summary: `${input.findings.length} finding(s), ${input.events.length} event(s)`
    }
  });

  return {
    path: input.reportPath,
    markdown,
    event
  };
}

export function renderMarkdownReport(input: GenerateReportInput): string {
  const durationMs = Math.max(
    0,
    Date.parse(input.endedAt) - Date.parse(input.startedAt)
  );
  const displayCwd = input.redactPaths ? redactPath(input.cwd) : input.cwd;
  const includeRawLocalData = input.includeRawLocalData === true;
  const displayCommand = includeRawLocalData
    ? sanitizeReportText(input.command.join(" "), input.redactPaths === true)
    : `[command:${hashJson(input.command).slice(0, 16)}]`;
  const commandEvents = input.events.filter(
    (
      event
    ): event is Extract<
      OnPathEvent,
      { type: "command.started" | "command.ended" }
    > => event.type === "command.started" || event.type === "command.ended"
  );
  const policyEvents = input.events.filter(
    (event): event is Extract<OnPathEvent, { type: "policy.decision" }> =>
      event.type === "policy.decision"
  );

  const lines = [
    "# OnPath Session Report",
    "",
    "## Session",
    "",
    `- Session ID: ${input.sessionId}`,
    `- CWD: ${displayCwd}`,
    `- Command: ${displayCommand}`,
    `- Started: ${input.startedAt}`,
    `- Ended: ${input.endedAt}`,
    `- Duration: ${displayDuration(durationMs)}`,
    `- Exit code: ${input.exitCode ?? "unknown"}`,
    "",
    "## Timeline",
    "",
    ...input.events.map(
      (event) => `- ${event.occurredAt} ${event.type} (${event.id})`
    ),
    "",
    "## Command Attempts",
    "",
    ...(commandEvents.length > 0
      ? commandEvents.map((event) => commandEventLine(event, input))
      : ["No command attempts recorded."]),
    "",
    "## Findings",
    "",
    ...(input.findings.length > 0
      ? input.findings.flatMap((finding) => findingLines(finding, input))
      : ["No detector findings."]),
    "",
    "## Policy Decisions",
    "",
    ...(policyEvents.length > 0
      ? policyEvents.map((event) => policyDecisionLine(event))
      : ["No policy decisions recorded."]),
    "",
    `Report path: ${input.redactPaths ? redactPath(input.reportPath) : input.reportPath}`,
    ""
  ];

  return `${lines.join("\n")}\n`;
}

function commandEventLine(
  event: Extract<OnPathEvent, { type: "command.started" | "command.ended" }>,
  input: Pick<GenerateReportInput, "redactPaths" | "includeRawLocalData">
): string {
  if (event.type === "command.started") {
    const command = input.includeRawLocalData
      ? sanitizeReportText(
          event.payload.commandText,
          input.redactPaths === true
        )
      : `[command:${event.payload.commandHash.slice(0, 16)}]`;
    return `- Started: ${command} (${event.id})`;
  }
  return `- Ended: ${event.payload.commandHash} exit=${event.payload.exitCode ?? "unknown"} (${event.id})`;
}

function findingLines(
  finding: DetectorFindingPayload,
  input: Pick<GenerateReportInput, "redactPaths" | "includeRawLocalData">
): string[] {
  const redactPaths = input.redactPaths === true;
  const includeRawLocalData = input.includeRawLocalData === true;
  return [
    `### ${sanitizeReportText(finding.title, redactPaths)}`,
    "",
    `- Finding ID: ${finding.findingId}`,
    `- Detector: ${finding.detectorId}`,
    `- Severity: ${finding.severity}`,
    `- Confidence: ${finding.confidence}`,
    `- Summary: ${summaryText(finding, redactPaths, includeRawLocalData)}`,
    `- Evidence IDs: ${finding.evidenceEventIds.join(", ")}`,
    finding.repeatedCommand && includeRawLocalData
      ? `- Repeated command: ${sanitizeReportText(finding.repeatedCommand, redactPaths)}`
      : finding.commandHash
        ? `- Repeated command hash: ${finding.commandHash}`
        : undefined,
    finding.failureExcerpt && includeRawLocalData
      ? `- Failure: ${sanitizeReportText(finding.failureExcerpt, redactPaths)}`
      : finding.failureExcerpt
        ? `- Failure excerpt hash: ${hashString(finding.failureExcerpt)}`
        : undefined,
    finding.filePathHash
      ? `- File path hash: ${finding.filePathHash}`
      : undefined,
    finding.fileChangeCount
      ? `- File change count: ${finding.fileChangeCount}`
      : undefined,
    finding.inferenceMode
      ? `- Semantic inference mode: ${finding.inferenceMode}`
      : undefined,
    finding.remoteContacted !== undefined
      ? `- Remote contacted: ${finding.remoteContacted ? "yes" : "no"}`
      : undefined,
    finding.explanation
      ? `- Explanation: ${sanitizeReportText(finding.explanation, redactPaths)}`
      : undefined,
    finding.deterministicSupportEventIds?.length
      ? `- Deterministic support IDs: ${finding.deterministicSupportEventIds.join(", ")}`
      : undefined,
    finding.recoveryPrompt && includeRawLocalData
      ? `\nRecovery prompt:\n\n\`\`\`text\n${sanitizeReportText(finding.recoveryPrompt, redactPaths)}\n\`\`\``
      : finding.recoveryPrompt
        ? `- Recovery prompt hash: ${hashString(finding.recoveryPrompt)}`
        : undefined,
    ""
  ].filter((line): line is string => Boolean(line));
}

function policyDecisionLine(
  event: Extract<OnPathEvent, { type: "policy.decision" }>
): string {
  const reason = event.payload.reason
    ? ` reasonHash="${hashString(event.payload.reason)}"`
    : "";
  return `- ${event.payload.action} via ${event.payload.policySource}/${event.payload.ruleId} for ${event.payload.findingId}${reason} (${event.id})`;
}

function sanitizeReportText(text: string, redactPaths: boolean): string {
  return redactPaths ? redactSensitiveText(text) : redactSecrets(text);
}

function summaryText(
  finding: DetectorFindingPayload,
  redactPaths: boolean,
  includeRawLocalData: boolean
): string {
  if (includeRawLocalData || !finding.repeatedCommand || !finding.commandHash) {
    return sanitizeReportText(finding.summary, redactPaths);
  }
  return sanitizeReportText(
    finding.summary.replaceAll(
      finding.repeatedCommand,
      `[command:${finding.commandHash.slice(0, 16)}]`
    ),
    redactPaths
  );
}
