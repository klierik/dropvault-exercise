---
name: maintaining-docs
description: Use when creating, editing, moving or deleting any .md file in DropVault; when a code change alters behaviour, an invariant, a default, the stack, an env var, a command, setup, a test or a cut feature that README.md, DECISIONS.md, CLAUDE.md, a .claude/rules/ file, .env.example or the verify-dropvault skill describes; before committing; before calling a task done; before submission. Symptoms include "document this", "update the docs", "update README", "DECISIONS.md", "KPIs", "what was cut", "add a doc", "where does this go", new env var, new script, changed default, swapped library or data store, a deadline tempting you to "polish docs later".
---

# Maintaining docs (DropVault)

Reviewers start the system from `README.md`, then hold a live session comparing `DECISIONS.md` against the code. **A doc that disagrees with the code is a bug, scored like one.** Stale text is worse than short text.

## The doc set: one fact, one home

| File | Owns | Never put here |
|---|---|---|
| `README.md` | What it is; setup in ≤ 2 commands from a clean machine (< 10 min); test logins; how to run tests and the proof tests; **what was cut** | Design rationale (→ DECISIONS) |
| `DECISIONS.md` | The seven decisions (inventory model, concurrency, reservation state + expiry, webhook handling, late payment, caching, data stores) as options / choice / trade-off; KPIs (caching, latency, scale at 300k players / 10k units on AWS, security, own KPI); AI-workflow section with one case where Claude was wrong and how it was caught | Setup steps, changelog |
| `AI_LOG.md` | Main user prompts, verbatim, in order | Anything else. Edit only through the `maintaining-ai-log` skill |
| `CLAUDE.md` | Agent guidance for the whole repo: status, repository map, toolchain, root commands, invariants, working rules | Per-workspace facts (→ `.claude/rules/`), human docs, decision rationale |
| `.claude/rules/<workspace>.md` | Path-scoped facts for one workspace (`backend`, `contracts`, `payment-mock`, `frontend`): stack, layout, commands, env notes | Conventions (→ the workspace's skill), rationale |
| `.env.example` (each app that reads env) | Every env var the code reads, with a safe placeholder and a one-line comment | Real values |
| `.claude/skills/verify-dropvault/SKILL.md` | How to run the four proof tests against the running stack | Test design rationale (→ DECISIONS) |

No other docs. No `docs/` tree, no `*_SUMMARY.md`, `NOTES.md`, `TODO.md`, `ARCHITECTURE.md`, README next to code. A new fact goes into the file in the table that owns it. Language: English (AI_LOG prompts stay in their original language).

## Change → doc map

| You changed… | Update in the same commit |
|---|---|
| A default or config knob (reservation TTL, per-player limit source, timeouts) | DECISIONS (section that names it) + `.env.example` + README if a user sees it |
| Concurrency mechanism, locking, data store, cache, queue | DECISIONS: that decision **and** the KPIs that depend on it (latency, scale, caching) |
| Webhook / payment / late-payment handling | DECISIONS: webhook + late-payment sections; verify-dropvault if a proof test changes |
| `process.env.X` added or renamed | `.env.example` (the check script fails otherwise); README if setup needs a value |
| New or renamed command (`seed`, `test`, `dev`), new service in compose | README setup / test section + the workspace's `.claude/rules/` file (root-level command → CLAUDE.md toolchain) |
| Workspace created, stack or layout changed | That workspace's `.claude/rules/` file (replace its planned/Status part with real layout and commands) + CLAUDE.md **Status** and repository map |
| Proof test added, renamed or changed | verify-dropvault SKILL + README test section |
| Feature dropped or reduced | README **What was cut** (what, why, what it would take) |
| A deviation from the brief or from CLAUDE.md invariants | Stop and ask the user first; if kept, record it in DECISIONS as a deliberate trade-off |

Several rows match → update each. Grep the docs for the old value (`grep -rn "7 min\|420\|row lock" *.md`) to catch every stale mention, not just the first.

## Deadline pressure

Docs are part of the deliverable, not polish. When time is short:

- Write the **short, accurate** version now (two honest lines beat a stale page). Never leave old text describing removed behaviour.
- Cut from the optional features, and record the cut in README. Never cut a DECISIONS update that the code change made necessary.
- Mark anything you did not measure as `unmeasured` / `estimate`; never invent KPI numbers.

## Before committing or calling it done

```bash
bash .claude/skills/maintaining-docs/scripts/check-docs.sh            # during work
bash .claude/skills/maintaining-docs/scripts/check-docs.sh --final    # before submission
```

- `ERROR` → fix before committing.
- `WARN docs-drift` → code changed but no doc did. Walk the change → doc map and decide deliberately; say which row you checked.
- `--final` also fails on a missing deliverable, a missing DECISIONS section, or a CLAUDE.md that still says "Empty repo".

## Rationalizations

| Excuse | Reality |
|---|---|
| "I'll polish DECISIONS.md if time remains" | Stale DECISIONS contradicts the code in the live session. Update it with the code; make it short, not late. |
| "The code is self-documenting" | Reviewers grade the written answers against the code. |
| "Add a separate doc for this topic" | One home per fact; extend the owning file. |
| "`.env.example` can wait" | The ≤ 2-command setup breaks on a clean machine. |
| "The change is tiny, no doc mentions it" | Grep first; a default value is usually quoted somewhere. |

## Red flags: stop

- About to commit code with `WARN docs-drift` and no reason stated.
- Created a new `.md` outside the doc set.
- A number in DECISIONS that nobody measured, without `estimate`.
- Changed a value from CLAUDE.md invariants (7-minute default, config-driven limit) without asking.
