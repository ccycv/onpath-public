import { z } from "zod";

import {
  type DetectorFindingPayload,
  type FindingSeverity,
  createEvent,
  createId
} from "@onpath/core";

export const policyActionSchema = z.enum([
  "warn",
  "pause",
  "block",
  "acknowledge",
  "bypass"
]);

export const policySourceSchema = z.enum([
  "cli",
  "project",
  "user",
  "team",
  "default"
]);

export const policyMatchSchema = z
  .object({
    detectorId: z.string().min(1).optional(),
    severity: z.enum(["info", "warning", "critical"]).optional(),
    adapterName: z.string().min(1).optional(),
    minAttempts: z.number().int().positive().optional()
  })
  .strict()
  .refine((match) => Object.keys(match).length > 0, {
    message: "Policy rule must include at least one match condition"
  });

export const policyRuleSchema = z
  .object({
    id: z.string().min(1),
    description: z.string().optional(),
    when: policyMatchSchema,
    action: policyActionSchema,
    requireReason: z.boolean().optional()
  })
  .strict();

export const agentStallPolicySchema = z
  .object({
    schemaVersion: z.literal(1),
    rules: z.array(policyRuleSchema)
  })
  .strict();

export type PolicyAction = z.infer<typeof policyActionSchema>;
export type PolicySource = z.infer<typeof policySourceSchema>;
export type PolicyRule = z.infer<typeof policyRuleSchema>;
export type OnPathPolicy = z.infer<typeof agentStallPolicySchema>;

export type PolicyBundle = {
  source: PolicySource;
  policy: OnPathPolicy;
};

export type PolicyDecision = {
  decisionId: string;
  ruleId: string;
  detectorId: string;
  findingId: string;
  action: PolicyAction;
  reason?: string;
  policySource: PolicySource;
  severity: FindingSeverity;
  summary: string;
  requireReason: boolean;
};

export type PolicyDecisionInput = {
  finding: DetectorFindingPayload;
  adapterName?: string;
  policies?: PolicyBundle[];
  cliAction?: PolicyAction;
  bypassReason?: string;
};

const SOURCE_PRECEDENCE: Record<PolicySource, number> = {
  cli: 0,
  project: 1,
  user: 2,
  team: 3,
  default: 4
};

const ACTION_RESTRICTIVENESS: Record<PolicyAction, number> = {
  bypass: 0,
  acknowledge: 1,
  warn: 2,
  pause: 3,
  block: 4
};

export function validatePolicy(policy: unknown): OnPathPolicy {
  return agentStallPolicySchema.parse(policy);
}

export function createPolicyBundle(
  source: PolicySource,
  policy: unknown
): PolicyBundle {
  return {
    source: policySourceSchema.parse(source),
    policy: validatePolicy(policy)
  };
}

export function evaluatePolicyDecision(
  input: PolicyDecisionInput
): PolicyDecision {
  const candidates = matchingCandidates(input);
  candidates.sort(compareCandidates);
  const selected = candidates[0] ?? defaultCandidate(input.finding);

  if (
    selected.rule.action === "bypass" &&
    selected.rule.requireReason === true &&
    !input.bypassReason
  ) {
    throw new Error(
      `Policy rule ${selected.rule.id} requires a bypass reason.`
    );
  }

  const reason =
    selected.rule.action === "bypass" ? input.bypassReason : undefined;

  return {
    decisionId: createId("pol"),
    ruleId: selected.rule.id,
    detectorId: input.finding.detectorId,
    findingId: input.finding.findingId,
    action: selected.rule.action,
    reason,
    policySource: selected.source,
    severity: input.finding.severity,
    summary: policyDecisionSummary(selected.rule, selected.source, reason),
    requireReason: selected.rule.requireReason === true
  };
}

export function createPolicyDecisionEvent(input: {
  sessionId: string;
  decision: PolicyDecision;
  occurredAt?: string;
}) {
  return createEvent({
    sessionId: input.sessionId,
    type: "policy.decision",
    source: "policy",
    occurredAt: input.occurredAt,
    payload: input.decision
  });
}

export function actionRank(action: PolicyAction): number {
  return ACTION_RESTRICTIVENESS[action];
}

type Candidate = {
  source: PolicySource;
  rule: PolicyRule;
};

function matchingCandidates(input: PolicyDecisionInput): Candidate[] {
  const candidates: Candidate[] = [];

  if (input.cliAction) {
    candidates.push({
      source: "cli",
      rule: {
        id: "cli-action",
        description: "Explicit CLI intervention action",
        when: { detectorId: input.finding.detectorId },
        action: input.cliAction
      }
    });
  }

  for (const bundle of input.policies ?? []) {
    for (const rule of bundle.policy.rules) {
      if (matchesRule(rule, input)) {
        candidates.push({
          source: bundle.source,
          rule
        });
      }
    }
  }

  return candidates;
}

function matchesRule(rule: PolicyRule, input: PolicyDecisionInput): boolean {
  const { when } = rule;
  if (when.detectorId && when.detectorId !== input.finding.detectorId) {
    return false;
  }
  if (when.severity && when.severity !== input.finding.severity) {
    return false;
  }
  if (when.adapterName && when.adapterName !== input.adapterName) {
    return false;
  }
  if (
    when.minAttempts !== undefined &&
    (input.finding.attempts ?? 0) < when.minAttempts
  ) {
    return false;
  }
  return true;
}

function compareCandidates(a: Candidate, b: Candidate): number {
  const precedence = SOURCE_PRECEDENCE[a.source] - SOURCE_PRECEDENCE[b.source];
  if (precedence !== 0) {
    return precedence;
  }
  return (
    ACTION_RESTRICTIVENESS[b.rule.action] -
    ACTION_RESTRICTIVENESS[a.rule.action]
  );
}

function defaultCandidate(finding: DetectorFindingPayload): Candidate {
  return {
    source: "default",
    rule: {
      id: "default-warn",
      description: "Built-in warning behavior",
      when: { detectorId: finding.detectorId },
      action: "warn"
    }
  };
}

function policyDecisionSummary(
  rule: PolicyRule,
  source: PolicySource,
  reason?: string
): string {
  const description = rule.description ? `: ${rule.description}` : "";
  const reasonText = reason ? ` Reason: ${reason}` : "";
  return `Policy ${source}/${rule.id} selected ${rule.action}${description}.${reasonText}`;
}
