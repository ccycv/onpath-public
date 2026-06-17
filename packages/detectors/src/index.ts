import {
  type OnPathEvent,
  type DetectorFindingPayload,
  createId,
  displayDuration,
  hashString,
  redactSecrets,
  redactSensitiveText,
  validateEvent
} from "@onpath/core";

export type DetectorConfig = {
  threshold: number;
  timeBudgetMs?: number;
  repeatedEditThreshold?: number;
};

export type DetectorInput = {
  sessionId: string;
  events: OnPathEvent[];
  config: DetectorConfig;
  now: string;
};

export type DetectorFinding = DetectorFindingPayload;

export type SemanticInferenceMode = "disabled" | "local" | "remote" | "hybrid";

export type SemanticActiveInferenceMode = Exclude<
  SemanticInferenceMode,
  "disabled"
>;

export type SemanticRedactionMode = "strict" | "balanced";

export type SemanticEvidenceBudget = {
  maxEvents: number;
  maxExcerptCharacters: number;
};

export type SemanticDetectorConfig = {
  inferenceMode: SemanticInferenceMode;
  redactionMode: SemanticRedactionMode;
  evidenceBudget: SemanticEvidenceBudget;
  remoteOptIn: boolean;
};

export type SemanticDetectorConfigInput = Partial<SemanticDetectorConfig> & {
  evidenceBudget?: Partial<SemanticEvidenceBudget>;
};

export type SemanticEvidence = {
  eventId: string;
  eventType: OnPathEvent["type"];
  occurredAt: string;
  kind:
    | "command"
    | "command-result"
    | "terminal-output"
    | "file-change"
    | "detector-finding";
  contentHash: string;
  excerpt?: string;
};

export type SemanticInferenceRequest = {
  sessionId: string;
  inferenceMode: SemanticActiveInferenceMode;
  redactionMode: SemanticRedactionMode;
  evidence: SemanticEvidence[];
  deterministicSupportEventIds: string[];
};

export type SemanticInferenceResponse = {
  stuck: boolean;
  confidence: number;
  title?: string;
  summary: string;
  explanation: string;
  recoveryPrompt?: string;
  evidenceEventIds?: string[];
  remoteContacted?: boolean;
};

export type SemanticInferenceClient = {
  infer(
    request: SemanticInferenceRequest
  ): SemanticInferenceResponse | Promise<SemanticInferenceResponse>;
};

export type SemanticDetectorInput = DetectorInput & {
  semanticConfig?: SemanticDetectorConfigInput;
};

export type SemanticDetectorFinding = DetectorFinding & {
  detectorId: "semantic-loop";
  inferenceMode: SemanticActiveInferenceMode;
  explanation: string;
  remoteContacted: boolean;
  deterministicSupportEventIds: string[];
};

export type SemanticEvaluationFixture = {
  schemaVersion: 1;
  name: string;
  description: string;
  expected: {
    semanticStuck: boolean;
    reason: string;
  };
  events: OnPathEvent[];
};

export type SemanticFixtureEvaluation = {
  fixtureName: string;
  expectedStuck: boolean;
  actualStuck: boolean;
  passed: boolean;
  findings: SemanticDetectorFinding[];
  remoteContacted: boolean;
};

export const DEFAULT_SEMANTIC_CONFIG: SemanticDetectorConfig = {
  inferenceMode: "disabled",
  redactionMode: "strict",
  evidenceBudget: {
    maxEvents: 12,
    maxExcerptCharacters: 400
  },
  remoteOptIn: false
};

type CommandAttempt = {
  eventId: string;
  occurredAt: string;
  commandText: string;
  normalizedCommand: string;
  commandHash: string;
  exitCode?: number;
  outputSignature?: string;
  failureExcerpt?: string;
};

type FileChangeAttempt = {
  eventId: string;
  occurredAt: string;
  filePathHash: string;
  displayPath?: string;
  changeType: "add" | "change" | "unlink";
  contentHash?: string;
};

export const DEFAULT_REPEATED_EDIT_THRESHOLD = 5;

export function runDetectors(input: DetectorInput): DetectorFinding[] {
  return [
    detectRepeatedCommand(input),
    detectRepeatedFailure(input),
    detectRepeatedTerminalOutput(input),
    detectRepeatedFileEdits(input),
    detectTimeBudgetExceeded(input),
    detectNoProgressSession(input)
  ].flat();
}

export function validateSemanticDetectorConfig(
  input: unknown = {}
): SemanticDetectorConfig {
  if (input === undefined || input === null) {
    return DEFAULT_SEMANTIC_CONFIG;
  }

  if (typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Semantic detector config must be an object.");
  }

  const value = input as Record<string, unknown>;
  const inferenceMode = parseEnumValue(
    value.inferenceMode,
    ["disabled", "local", "remote", "hybrid"],
    DEFAULT_SEMANTIC_CONFIG.inferenceMode,
    "semantic inference mode"
  );
  const redactionMode = parseEnumValue(
    value.redactionMode,
    ["strict", "balanced"],
    DEFAULT_SEMANTIC_CONFIG.redactionMode,
    "semantic redaction mode"
  );
  const remoteOptIn =
    value.remoteOptIn === undefined
      ? DEFAULT_SEMANTIC_CONFIG.remoteOptIn
      : value.remoteOptIn === true;

  const rawBudget = value.evidenceBudget;
  if (
    rawBudget !== undefined &&
    (rawBudget === null ||
      typeof rawBudget !== "object" ||
      Array.isArray(rawBudget))
  ) {
    throw new Error("Semantic evidence budget must be an object.");
  }

  const budget = rawBudget as Record<string, unknown> | undefined;
  const maxEvents = parsePositiveInteger(
    budget?.maxEvents,
    DEFAULT_SEMANTIC_CONFIG.evidenceBudget.maxEvents,
    "semantic evidence maxEvents"
  );
  const maxExcerptCharacters = parsePositiveInteger(
    budget?.maxExcerptCharacters,
    DEFAULT_SEMANTIC_CONFIG.evidenceBudget.maxExcerptCharacters,
    "semantic evidence maxExcerptCharacters"
  );

  if (
    (inferenceMode === "remote" || inferenceMode === "hybrid") &&
    !remoteOptIn
  ) {
    throw new Error("Remote semantic inference requires explicit opt-in.");
  }

  return {
    inferenceMode,
    redactionMode,
    evidenceBudget: {
      maxEvents,
      maxExcerptCharacters
    },
    remoteOptIn
  };
}

export function buildSemanticInferenceRequest(
  input: SemanticDetectorInput
): SemanticInferenceRequest | null {
  const config = validateSemanticDetectorConfig(input.semanticConfig);
  if (config.inferenceMode === "disabled") {
    return null;
  }

  const evidence = input.events
    .map((event) => semanticEvidenceFromEvent(event, config))
    .filter((event): event is SemanticEvidence => Boolean(event))
    .slice(-config.evidenceBudget.maxEvents);

  return {
    sessionId: input.sessionId,
    inferenceMode: config.inferenceMode,
    redactionMode: config.redactionMode,
    evidence,
    deterministicSupportEventIds: deterministicSupportEventIds(input.events)
  };
}

export async function detectSemanticLoop(
  input: SemanticDetectorInput,
  client?: SemanticInferenceClient
): Promise<SemanticDetectorFinding[]> {
  const request = buildSemanticInferenceRequest(input);
  if (!request || request.evidence.length === 0 || !client) {
    return [];
  }

  const response = await client.infer(request);
  if (!response.stuck) {
    return [];
  }

  const evidenceEventIds =
    response.evidenceEventIds && response.evidenceEventIds.length > 0
      ? response.evidenceEventIds
      : request.evidence.map((evidence) => evidence.eventId);
  const title = response.title ?? "Semantic stuck loop detected";
  const recoveryPrompt =
    response.recoveryPrompt ?? semanticLoopPrompt(response.explanation);

  return [
    {
      findingId: createId("find"),
      detectorId: "semantic-loop",
      severity: "warning",
      confidence: clampConfidence(response.confidence),
      evidenceEventIds,
      title,
      summary: response.summary,
      recoveryPrompt,
      inferenceMode: request.inferenceMode,
      explanation: response.explanation,
      remoteContacted:
        response.remoteContacted ??
        (request.inferenceMode === "remote" ||
          request.inferenceMode === "hybrid"),
      deterministicSupportEventIds: request.deterministicSupportEventIds
    }
  ];
}

export function validateSemanticEvaluationFixture(
  fixture: unknown
): SemanticEvaluationFixture {
  if (
    fixture === null ||
    typeof fixture !== "object" ||
    Array.isArray(fixture)
  ) {
    throw new Error("Semantic fixture must be an object.");
  }

  const value = fixture as Record<string, unknown>;
  if (value.schemaVersion !== 1) {
    throw new Error("Semantic fixture schemaVersion must be 1.");
  }
  if (typeof value.name !== "string" || value.name.length === 0) {
    throw new Error("Semantic fixture name is required.");
  }
  if (typeof value.description !== "string" || value.description.length === 0) {
    throw new Error("Semantic fixture description is required.");
  }
  if (
    value.expected === null ||
    typeof value.expected !== "object" ||
    Array.isArray(value.expected)
  ) {
    throw new Error("Semantic fixture expected result is required.");
  }
  const expected = value.expected as Record<string, unknown>;
  if (typeof expected.semanticStuck !== "boolean") {
    throw new Error("Semantic fixture expected.semanticStuck must be boolean.");
  }
  if (typeof expected.reason !== "string" || expected.reason.length === 0) {
    throw new Error("Semantic fixture expected.reason is required.");
  }
  if (!Array.isArray(value.events) || value.events.length === 0) {
    throw new Error("Semantic fixture events are required.");
  }

  return {
    schemaVersion: 1,
    name: value.name,
    description: value.description,
    expected: {
      semanticStuck: expected.semanticStuck,
      reason: expected.reason
    },
    events: value.events.map((event) => validateEvent(event))
  };
}

export async function evaluateSemanticFixture(
  fixture: SemanticEvaluationFixture,
  input: {
    sessionId?: string;
    semanticConfig: SemanticDetectorConfigInput;
    client?: SemanticInferenceClient;
    now?: string;
  }
): Promise<SemanticFixtureEvaluation> {
  const findings = await detectSemanticLoop(
    {
      sessionId:
        input.sessionId ?? fixture.events[0]?.sessionId ?? "ses_fixture",
      events: fixture.events,
      config: { threshold: 4 },
      now: input.now ?? new Date().toISOString(),
      semanticConfig: input.semanticConfig
    },
    input.client
  );
  const actualStuck = findings.length > 0;

  return {
    fixtureName: fixture.name,
    expectedStuck: fixture.expected.semanticStuck,
    actualStuck,
    passed: actualStuck === fixture.expected.semanticStuck,
    findings,
    remoteContacted: findings.some((finding) => finding.remoteContacted)
  };
}

export function detectRepeatedCommand(input: DetectorInput): DetectorFinding[] {
  const attempts = startedCommandAttempts(input.events);
  const byCommand = groupBy(attempts, (attempt) => attempt.commandHash);
  const findings: DetectorFinding[] = [];

  for (const group of byCommand.values()) {
    if (group.length < input.config.threshold) {
      continue;
    }

    const first = group[0];
    const latest = group.at(-1);
    if (!first || !latest) {
      continue;
    }

    findings.push({
      findingId: createId("find"),
      detectorId: "repeated-command",
      severity: "warning",
      confidence: 0.8,
      evidenceEventIds: group.map((attempt) => attempt.eventId),
      title: "Repeated command detected",
      summary: `Command repeated ${group.length} times: ${first.commandText}`,
      recoveryPrompt: repeatedCommandPrompt(first.commandText),
      repeatedCommand: first.commandText,
      attempts: group.length,
      elapsedMs: elapsedMs(first.occurredAt, latest.occurredAt),
      commandHash: first.commandHash
    });
  }

  return findings;
}

export function detectRepeatedFailure(input: DetectorInput): DetectorFinding[] {
  const attempts = endedCommandAttempts(input.events).filter(
    (attempt) => attempt.outputSignature
  );
  const byCommandAndOutput = groupBy(
    attempts,
    (attempt) => `${attempt.commandHash}:${attempt.outputSignature ?? ""}`
  );
  const findings: DetectorFinding[] = [];

  for (const group of byCommandAndOutput.values()) {
    if (group.length < input.config.threshold) {
      continue;
    }

    const first = group[0];
    const latest = group.at(-1);
    if (!first || !latest || !first.outputSignature) {
      continue;
    }

    const failureExcerpt = first.failureExcerpt ?? first.outputSignature;
    findings.push({
      findingId: createId("find"),
      detectorId: "repeated-failure-output",
      severity: "warning",
      confidence: 0.95,
      evidenceEventIds: group.map((attempt) => attempt.eventId),
      title: "Repeated failure output detected",
      summary: `Command produced the same failure ${group.length} times: ${first.commandText}`,
      recoveryPrompt: repeatedFailurePrompt(first.commandText, failureExcerpt),
      repeatedCommand: first.commandText,
      failureExcerpt,
      attempts: group.length,
      elapsedMs: elapsedMs(first.occurredAt, latest.occurredAt),
      commandHash: first.commandHash,
      outputSignature: first.outputSignature
    });
  }

  return findings;
}

export function detectRepeatedTerminalOutput(
  input: DetectorInput
): DetectorFinding[] {
  const attempts = terminalOutputAttempts(input.events).filter(
    (attempt) => attempt.outputSignature
  );
  const bySignature = groupBy(
    attempts,
    (attempt) => attempt.outputSignature ?? ""
  );
  const findings: DetectorFinding[] = [];

  for (const group of bySignature.values()) {
    if (group.length < input.config.threshold) {
      continue;
    }

    const first = group[0];
    const latest = group.at(-1);
    if (!first || !latest || !first.outputSignature) {
      continue;
    }

    const failureExcerpt = first.failureExcerpt ?? first.outputSignature;
    findings.push({
      findingId: createId("find"),
      detectorId: "repeated-failure-output",
      severity: "warning",
      confidence: 0.9,
      evidenceEventIds: group.map((attempt) => attempt.eventId),
      title: "Repeated failure output detected",
      summary: `Terminal output repeated the same failure ${group.length} times while the session was still active.`,
      recoveryPrompt: repeatedFailurePrompt(
        "active agent session",
        failureExcerpt
      ),
      failureExcerpt,
      attempts: group.length,
      elapsedMs: elapsedMs(first.occurredAt, latest.occurredAt),
      outputSignature: first.outputSignature
    });
  }

  return findings;
}

export function detectRepeatedFileEdits(
  input: DetectorInput
): DetectorFinding[] {
  const threshold =
    input.config.repeatedEditThreshold ?? DEFAULT_REPEATED_EDIT_THRESHOLD;
  const changes = fileChangeAttempts(input.events);
  const byFile = groupBy(changes, (change) => change.filePathHash);
  const commandResults = endedCommandAttempts(input.events);
  const findings: DetectorFinding[] = [];

  for (const group of byFile.values()) {
    if (group.length < threshold) {
      continue;
    }

    const first = group[0];
    const latest = group.at(-1);
    if (!first || !latest) {
      continue;
    }

    if (
      hasSuccessfulCommandBetween(
        commandResults,
        first.occurredAt,
        latest.occurredAt
      )
    ) {
      continue;
    }

    const displayPath = first.displayPath ?? `path:${first.filePathHash}`;
    findings.push({
      findingId: createId("find"),
      detectorId: "repeated-file-edit",
      severity: "warning",
      confidence: 0.75,
      evidenceEventIds: group.map((change) => change.eventId),
      title: "Repeated file edit detected",
      summary: `File changed ${group.length} times without a successful command: ${displayPath}`,
      recoveryPrompt: repeatedFileEditPrompt(displayPath),
      attempts: group.length,
      elapsedMs: elapsedMs(first.occurredAt, latest.occurredAt),
      filePathHash: first.filePathHash,
      fileChangeCount: group.length
    });
  }

  return findings;
}

export function detectTimeBudgetExceeded(
  input: DetectorInput
): DetectorFinding[] {
  const budget = input.config.timeBudgetMs;
  if (budget === undefined) {
    return [];
  }

  const session = sessionWindow(input.events, input.now);
  if (!session || session.elapsedMs <= budget) {
    return [];
  }

  return [
    {
      findingId: createId("find"),
      detectorId: "time-budget-exceeded",
      severity: "warning",
      confidence: 0.7,
      evidenceEventIds: session.evidenceEventIds,
      title: "Time budget exceeded",
      summary: `Session ran for ${displayDuration(session.elapsedMs)}, exceeding the configured budget of ${displayDuration(budget)}.`,
      recoveryPrompt: timeBudgetPrompt(session.elapsedMs, budget),
      elapsedMs: session.elapsedMs
    }
  ];
}

export function detectNoProgressSession(
  input: DetectorInput
): DetectorFinding[] {
  const budget = input.config.timeBudgetMs;
  if (budget === undefined) {
    return [];
  }

  const session = sessionWindow(input.events, input.now);
  if (!session || session.elapsedMs <= budget) {
    return [];
  }

  const commandResults = endedCommandAttempts(input.events);
  if (commandResults.some((attempt) => attempt.exitCode === 0)) {
    return [];
  }

  const repeatedCommand = largestRepeatedCommand(input);
  const repeatedEdit = largestRepeatedEdit(input);
  const evidence = [repeatedCommand, repeatedEdit]
    .filter((group): group is { count: number; evidenceEventIds: string[] } =>
      Boolean(group)
    )
    .sort((a, b) => b.count - a.count)[0];

  if (!evidence) {
    return [];
  }

  return [
    {
      findingId: createId("find"),
      detectorId: "no-progress-session",
      severity: "warning",
      confidence: 0.85,
      evidenceEventIds: [
        ...session.evidenceEventIds,
        ...evidence.evidenceEventIds
      ],
      title: "No-progress session detected",
      summary: `Session exceeded ${displayDuration(budget)} with no successful command and ${evidence.count} repeated action(s).`,
      recoveryPrompt: noProgressPrompt(),
      attempts: evidence.count,
      elapsedMs: session.elapsedMs
    }
  ];
}

export function repeatedFailurePrompt(
  command: string,
  failureExcerpt: string
): string {
  return [
    "Stop editing. Explain why this command is still producing the same failure.",
    `Command: ${command}`,
    `Failure: ${failureExcerpt}`,
    "Identify the exact branch, assertion, fixture, or dependency responsible before making another change."
  ].join("\n");
}

export function repeatedCommandPrompt(command: string): string {
  return [
    "Stop editing. Explain why this command is being repeated without progress.",
    `Command: ${command}`,
    "Identify what evidence would change before running it again."
  ].join("\n");
}

export function repeatedFileEditPrompt(pathLabel: string): string {
  return [
    "Stop editing. Explain why this file keeps changing without a successful command.",
    `File: ${pathLabel}`,
    "Identify the exact expected evidence before editing it again."
  ].join("\n");
}

export function timeBudgetPrompt(elapsedMs: number, budgetMs: number): string {
  return [
    "Stop and summarize progress before continuing.",
    `Elapsed time: ${displayDuration(elapsedMs)}`,
    `Configured budget: ${displayDuration(budgetMs)}`,
    "Name the remaining uncertainty and choose the smallest next verification step."
  ].join("\n");
}

export function noProgressPrompt(): string {
  return [
    "Stop editing and reassess the approach.",
    "List what has been tried, what evidence changed, and what evidence did not change.",
    "Choose one new diagnostic step before making another code change."
  ].join("\n");
}

export function semanticLoopPrompt(explanation: string): string {
  return [
    "Stop editing. Explain the loop before making another change.",
    `Semantic evidence: ${explanation}`,
    "Name the assumption being repeated and identify what evidence would disprove it."
  ].join("\n");
}

export function formatFindingWarning(
  finding: DetectorFinding,
  options: { includeRawLocalData?: boolean } = {}
): string {
  const includeRawLocalData = options.includeRawLocalData === true;
  const repeatedCommandLine =
    finding.repeatedCommand && includeRawLocalData
      ? `Repeated command: ${finding.repeatedCommand}`
      : finding.commandHash
        ? `Repeated command hash: ${finding.commandHash}`
        : undefined;
  const failureLine =
    finding.failureExcerpt && includeRawLocalData
      ? `Repeated failure: ${finding.failureExcerpt}`
      : finding.failureExcerpt
        ? `Repeated failure hash: ${hashString(finding.failureExcerpt)}`
        : undefined;
  const recoveryPromptLine =
    finding.recoveryPrompt && includeRawLocalData
      ? `Suggested recovery prompt:\n${redactSensitiveText(finding.recoveryPrompt)}`
      : finding.recoveryPrompt
        ? `Suggested recovery prompt hash: ${hashString(finding.recoveryPrompt)}`
        : undefined;
  return [
    "OnPath: possible stuck loop detected",
    `Finding type: ${finding.detectorId}`,
    repeatedCommandLine,
    finding.outputSignature
      ? `Repeated failure signature: ${finding.outputSignature}`
      : undefined,
    failureLine,
    finding.attempts ? `Attempts: ${finding.attempts}` : undefined,
    finding.elapsedMs !== undefined
      ? `Time spent: ${displayDuration(finding.elapsedMs)}`
      : undefined,
    finding.inferenceMode
      ? `Semantic inference mode: ${finding.inferenceMode}`
      : undefined,
    finding.remoteContacted !== undefined
      ? `Remote contacted: ${finding.remoteContacted ? "yes" : "no"}`
      : undefined,
    finding.explanation
      ? `Explanation: ${redactSensitiveText(finding.explanation)}`
      : undefined,
    finding.deterministicSupportEventIds?.length
      ? `Deterministic support events: ${finding.deterministicSupportEventIds.join(", ")}`
      : undefined,
    `Evidence events: ${finding.evidenceEventIds.join(", ")}`,
    recoveryPromptLine
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
}

function startedCommandAttempts(events: OnPathEvent[]): CommandAttempt[] {
  return events
    .filter(
      (event): event is Extract<OnPathEvent, { type: "command.started" }> =>
        event.type === "command.started"
    )
    .map((event) => ({
      eventId: event.id,
      occurredAt: event.occurredAt,
      commandText: event.payload.commandText,
      normalizedCommand: event.payload.normalizedCommand,
      commandHash: event.payload.commandHash
    }));
}

function endedCommandAttempts(events: OnPathEvent[]): CommandAttempt[] {
  const startedByHash = new Map<
    string,
    Extract<OnPathEvent, { type: "command.started" }>
  >();
  const attempts: CommandAttempt[] = [];

  for (const event of events) {
    if (event.type === "command.started") {
      startedByHash.set(event.payload.commandHash, event);
    }

    if (event.type === "command.ended") {
      const started = startedByHash.get(event.payload.commandHash);
      if (!started) {
        continue;
      }
      attempts.push({
        eventId: event.id,
        occurredAt: event.occurredAt,
        commandText: started.payload.commandText,
        normalizedCommand: started.payload.normalizedCommand,
        commandHash: event.payload.commandHash,
        exitCode: event.payload.exitCode,
        outputSignature: event.payload.outputSignature,
        failureExcerpt: event.payload.failureExcerpt
      });
    }
  }

  return attempts;
}

function terminalOutputAttempts(events: OnPathEvent[]): CommandAttempt[] {
  return events
    .filter(
      (event): event is Extract<OnPathEvent, { type: "terminal.output" }> =>
        event.type === "terminal.output" &&
        Boolean(event.payload.outputSignature)
    )
    .map((event) => ({
      eventId: event.id,
      occurredAt: event.occurredAt,
      commandText: "active agent session",
      normalizedCommand: "active agent session",
      commandHash: hashString("active agent session"),
      outputSignature: event.payload.outputSignature,
      failureExcerpt: event.payload.excerpt
    }));
}

function fileChangeAttempts(events: OnPathEvent[]): FileChangeAttempt[] {
  return events
    .filter(
      (event): event is Extract<OnPathEvent, { type: "file.changed" }> =>
        event.type === "file.changed"
    )
    .map((event) => ({
      eventId: event.id,
      occurredAt: event.occurredAt,
      filePathHash: event.payload.filePathHash,
      displayPath: event.payload.displayPath,
      changeType: event.payload.changeType,
      contentHash: event.payload.contentHash
    }));
}

function hasSuccessfulCommandBetween(
  attempts: CommandAttempt[],
  start: string,
  end: string
): boolean {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  return attempts.some((attempt) => {
    const occurred = Date.parse(attempt.occurredAt);
    return attempt.exitCode === 0 && occurred >= startMs && occurred <= endMs;
  });
}

function sessionWindow(
  events: OnPathEvent[],
  now: string
): { elapsedMs: number; evidenceEventIds: string[] } | undefined {
  const started = events.find(
    (event): event is Extract<OnPathEvent, { type: "session.started" }> =>
      event.type === "session.started"
  );
  if (!started) {
    return undefined;
  }

  const ended = events.findLast(
    (event): event is Extract<OnPathEvent, { type: "session.ended" }> =>
      event.type === "session.ended"
  );
  const elapsed =
    ended?.payload.elapsedMs ??
    Math.max(
      0,
      Date.parse(ended?.occurredAt ?? now) - Date.parse(started.occurredAt)
    );
  return {
    elapsedMs: elapsed,
    evidenceEventIds: ended ? [started.id, ended.id] : [started.id]
  };
}

function largestRepeatedCommand(
  input: DetectorInput
): { count: number; evidenceEventIds: string[] } | undefined {
  const groups = [
    ...groupBy(
      startedCommandAttempts(input.events),
      (attempt) => attempt.commandHash
    ).values()
  ]
    .filter((group) => group.length >= input.config.threshold)
    .sort((a, b) => b.length - a.length);
  const largest = groups[0];
  return largest
    ? {
        count: largest.length,
        evidenceEventIds: largest.map((attempt) => attempt.eventId)
      }
    : undefined;
}

function largestRepeatedEdit(
  input: DetectorInput
): { count: number; evidenceEventIds: string[] } | undefined {
  const threshold =
    input.config.repeatedEditThreshold ?? DEFAULT_REPEATED_EDIT_THRESHOLD;
  const groups = [
    ...groupBy(
      fileChangeAttempts(input.events),
      (change) => change.filePathHash
    ).values()
  ]
    .filter((group) => group.length >= threshold)
    .sort((a, b) => b.length - a.length);
  const largest = groups[0];
  return largest
    ? {
        count: largest.length,
        evidenceEventIds: largest.map((change) => change.eventId)
      }
    : undefined;
}

function groupBy<T>(items: T[], keyFn: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFn(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}

function elapsedMs(start: string, end: string): number {
  return Math.max(0, Date.parse(end) - Date.parse(start));
}

function semanticEvidenceFromEvent(
  event: OnPathEvent,
  config: SemanticDetectorConfig
): SemanticEvidence | null {
  switch (event.type) {
    case "command.started": {
      const excerpt =
        config.redactionMode === "balanced"
          ? truncateEvidence(event.payload.commandText, config)
          : undefined;
      return {
        eventId: event.id,
        eventType: event.type,
        occurredAt: event.occurredAt,
        kind: "command",
        contentHash: hashString(event.payload.commandText),
        excerpt
      };
    }
    case "command.ended": {
      const text =
        event.payload.failureExcerpt ?? event.payload.outputSignature ?? "";
      return {
        eventId: event.id,
        eventType: event.type,
        occurredAt: event.occurredAt,
        kind: "command-result",
        contentHash: hashString(text),
        excerpt: text ? truncateEvidence(text, config) : undefined
      };
    }
    case "terminal.output": {
      return {
        eventId: event.id,
        eventType: event.type,
        occurredAt: event.occurredAt,
        kind: "terminal-output",
        contentHash:
          event.payload.outputSignature ?? hashString(event.payload.text),
        excerpt: truncateEvidence(event.payload.text, config)
      };
    }
    case "file.changed": {
      return {
        eventId: event.id,
        eventType: event.type,
        occurredAt: event.occurredAt,
        kind: "file-change",
        contentHash: event.payload.contentHash ?? event.payload.filePathHash
      };
    }
    case "detector.finding": {
      return {
        eventId: event.id,
        eventType: event.type,
        occurredAt: event.occurredAt,
        kind: "detector-finding",
        contentHash: hashString(event.payload.summary),
        excerpt: truncateEvidence(event.payload.summary, config)
      };
    }
    default:
      return null;
  }
}

function deterministicSupportEventIds(events: OnPathEvent[]): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    if (event.type !== "detector.finding") {
      continue;
    }
    ids.add(event.id);
    for (const evidenceId of event.payload.evidenceEventIds) {
      ids.add(evidenceId);
    }
  }
  return [...ids];
}

function truncateEvidence(
  value: string,
  config: SemanticDetectorConfig
): string {
  const redacted = redactSecrets(value);
  return redacted.slice(0, config.evidenceBudget.maxExcerptCharacters);
}

function parseEnumValue<T extends string>(
  value: unknown,
  allowed: readonly T[],
  defaultValue: T,
  label: string
): T {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value === "string" && allowed.includes(value as T)) {
    return value as T;
  }
  throw new Error(`Invalid ${label}: ${formatUnknown(value)}`);
}

function parsePositiveInteger(
  value: unknown,
  defaultValue: number,
  label: string
): number {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  throw new Error(`Invalid ${label}: ${formatUnknown(value)}`);
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function formatUnknown(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return JSON.stringify(value);
  }
  return typeof value;
}
