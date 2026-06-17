# Phase 8: Team Policy Engine

## Goal

Let teams define intervention rules without changing detector implementations.

Status: complete for local public policy engine.

The policy engine should convert detector findings and session context into explainable actions such as warn, pause, block, acknowledge, or bypass.

Phase 8 implements the public local policy engine. It does not add team policy distribution, enterprise administration, remote sync, or shell-executing policy actions.

## Implemented Shape

Phase 8 added:

```text
packages/policy-engine
policy.decision event schema
CLI local policy flags
report policy decision rendering
```

Public source now includes:

- `OnPathPolicy`
- `PolicyRule`
- `PolicyAction`
- `PolicySource`
- `validatePolicy`
- `createPolicyBundle`
- `evaluatePolicyDecision`
- `createPolicyDecisionEvent`

Local CLI policy inputs:

```bash
onpath run --policy ./onpath.policy.json -- <command>
onpath run --user-policy ~/.config/onpath/policy.json -- <command>
onpath run --team-policy ./team.policy.json -- <command>
onpath run --policy ./onpath.policy.json --bypass-reason "Collecting one more trace" -- <command>
```

`--team-policy` is an explicit local enrollment input. It does not contact a team service.

## Product Boundary

Public source may include:

- Policy file schema.
- Local policy evaluation.
- Audit event types.
- Report rendering for policy decisions.

Paid or private surfaces may include:

- Team-managed policy distribution.
- Organization templates.
- Central audit review.
- Role-based bypass governance.

## Scope

Included:

- Define policy file format and precedence.
- Define policy actions and bypass behavior.
- Add local policy evaluation tests.
- Add audit events for policy decisions.
- Document local versus team-managed behavior.

Status: complete for public local behavior.

Excluded:

- Enterprise admin dashboard.
- Remote policy sync by default.
- Silent policy changes that weaken user privacy.
- Policy rules that execute shell commands.

## Policy Precedence

Initial precedence should be:

1. Explicit CLI flags for a single run.
2. Project policy file.
3. User-level local policy.
4. Team-managed policy, only when explicitly enrolled.
5. Built-in defaults.

More restrictive actions should win when two policies apply at the same precedence level.

Implemented precedence:

1. `--mode <warn|pause|block>` as the explicit CLI action.
2. `--policy <path>` project policy.
3. `--user-policy <path>` user local policy.
4. `--team-policy <path>` explicitly enrolled local team policy.
5. Built-in default warning behavior.

## Policy Actions

Supported action vocabulary:

- `warn`: print and report the finding.
- `pause`: require explicit local acknowledgement before continuing.
- `block`: stop the monitored command or prevent the next automated action.
- `acknowledge`: mark the finding reviewed.
- `bypass`: continue with a recorded reason.

Implemented behavior:

- `warn`, `pause`, and `block` create `intervention.requested` events from source `policy`.
- `acknowledge` and `bypass` create `intervention.resolved` events from source `policy`.
- `block` sets the OnPath exit code to `4` after the report is written.
- `bypass` requires `--bypass-reason` when the selected rule has `requireReason: true`.
- Every selected action creates a `policy.decision` audit event.

## Testing Plan

Required:

- Schema validation tests for policy files.
- Precedence tests.
- Action decision tests.
- Bypass audit tests.
- Report tests proving decisions are visible.
- Offline tests proving local policies need no team service.

Implemented test coverage:

- schema validation rejects command-like extra fields
- precedence tests
- same-source restrictiveness tests
- bypass reason tests
- audit event validation tests
- CLI local project policy integration test
- report rendering test

## Acceptance

- Policies are explainable and testable.
- Local source builds can run without team services.
- Policy decisions are recorded in local reports.
- Bypass behavior requires an explicit reason when configured.
- No policy action introduces remote PTY or shell control.

Status: complete.

Evidence:

- Policies are strict JSON and reject unknown fields such as shell commands.
- Source builds evaluate local policy files without a team service.
- `policy.decision` events are persisted in the local event store.
- Markdown reports include a Policy Decisions section.
- The policy engine has no network, PTY, or shell execution surface.

## Risks

- Policy complexity hiding why an action happened.
- Team policy weakening local privacy expectations.
- Blocking actions interrupting a legitimate developer workflow.

## Handoff

Phase 8 handoff is complete for local public policy. Future paid or private work can add team-managed policy distribution only after preserving the public schema, audit event, and explicit enrollment behavior.
