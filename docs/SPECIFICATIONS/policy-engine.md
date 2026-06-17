# Policy Engine Specification

## Scope

The policy engine is a Phase 8 capability for converting detector findings into intervention actions.

It must support local source builds without team services.

The public implementation lives in `packages/policy-engine`.

## Policy File Shape

Implemented shape:

```ts
type OnPathPolicy = {
  schemaVersion: 1;
  rules: PolicyRule[];
};

type PolicyRule = {
  id: string;
  description?: string;
  when: {
    detectorId?: string;
    severity?: "info" | "warning" | "critical";
    adapterName?: string;
    minAttempts?: number;
  };
  action: "warn" | "pause" | "block" | "acknowledge" | "bypass";
  requireReason?: boolean;
};
```

JSON should be the first implementation target. YAML can be considered later if configuration ergonomics need it.

The implementation uses strict JSON validation. Unknown rule fields are rejected so policies cannot smuggle shell execution fields into the schema.

## Precedence

Policy sources, highest to lowest:

1. Explicit CLI run flags.
2. Project policy file.
3. User local policy.
4. Team-managed policy after explicit enrollment.
5. Built-in defaults.

More restrictive actions win within the same precedence level.

The CLI maps policy sources as:

| Policy Source | CLI Input |
| --- | --- |
| `cli` | `--mode <warn|pause|block>` |
| `project` | `--policy <path>` |
| `user` | `--user-policy <path>` |
| `team` | `--team-policy <path>` |
| `default` | built-in warn |

`--team-policy` is explicit local enrollment and does not contact a team service.

## Audit Events

Policy decisions should emit a local event:

```ts
type PolicyDecisionPayload = {
  decisionId: string;
  ruleId: string;
  detectorId: string;
  findingId: string;
  action: "warn" | "pause" | "block" | "acknowledge" | "bypass";
  reason?: string;
  policySource: "cli" | "project" | "user" | "team" | "default";
  severity: "info" | "warning" | "critical";
  summary: string;
  requireReason: boolean;
};
```

Every detector finding should produce a policy decision event once policy evaluation is enabled in the CLI path.

## Security Rules

- Policy rules must not execute shell commands.
- Team policy cannot silently upload local session data.
- Bypass actions must be recorded when configured.
- Policy evaluation must be deterministic for the same input.
- Team-managed policy distribution is not part of public Phase 8.
- Policy evaluation must not call network services.

## Testing Requirements

- Schema validation tests.
- Precedence tests.
- Action resolution tests.
- Bypass audit tests.
- Report rendering tests.
- CLI local policy integration tests.
