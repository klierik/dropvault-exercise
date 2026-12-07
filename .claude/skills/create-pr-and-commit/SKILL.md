---
name: create-pr-and-commit
description: Use when committing in DropVault, writing a commit message, pushing, or opening or updating a pull request; when the user says "commit", "push", "wrap it up", "open a PR", "ready for review", "submit"; when a task, ticket, issue, "#N" or "Task N" is mentioned, linked or finished; when deciding the branch, PR base, commit split, Conventional Commit type or scope, whether AI_LOG.md goes in, or how the PR should be merged.
---

# Commit and PR (DropVault)

Reviewers read the commit history as evidence of how the work was done, and compare `AI_LOG.md` against it. History must be real, granular, and never rewritten.

## Branch model

- All work is committed and pushed on **`develop`**. Never commit to `main`, never push to `main`.
- `main` receives work only through a PR **`develop` → `main`**, opened when the user asks for a PR or for submission.
- One open PR at a time: if `develop` already has an open PR, pushing updates it. Refresh its body; do not open a second one.
- Never merge the PR yourself. Never `--squash`, `rebase -i`, `commit --amend` on pushed commits, or `push --force`.

## Task tracker: GitHub Issues

The project and its tasks live in GitHub: **https://github.com/klierik/dropvault-exercise/issues**. Every mention of a task, ticket, issue, `#N` or "Task N" means an issue in that repository; there is no other tracker.

- Read an issue: `gh issue view <N>` (repo `klierik/dropvault-exercise`, already the `origin` remote).
- Plan tasks are issues titled `Task <n>: …`, but **the issue number is not the task number** (Task 1 is #19). Find it by title, never by guessing: `gh issue list --state all --search "\"Task <n>:\" in:title"`.
- Link commits to the issue with a `Refs #N` footer line. **Never `Closes`/`Fixes #N` in a commit:** `develop` is the default branch, so the keyword closes the issue on push, before the work is reviewed.
- After pushing the commits for an issue, comment on it with the commit SHAs and the checks you ran (`gh issue comment <N> --body-file -`). Reporting only in chat does not count.
- Close an issue only when the user says the task is done: `gh issue close <N> --comment "<what was delivered>"`.

## 1. Preflight

```bash
git branch --show-current            # must print develop; otherwise: git switch develop
git status --short                   # know every changed file before staging
```

- Git hooks run for you: pre-commit runs the tests related to staged files, pre-push runs typecheck + lint + the full suite (start Postgres first). Never `--no-verify`; a failing hook means fix or report, not bypass.
- Run the tests for what you touched and read the result. If something you cannot fix fails, say so in the commit body and the PR; never claim a pass you did not see.
- Run `bash .claude/skills/maintaining-docs/scripts/check-docs.sh`. `ERROR` blocks the commit. `WARN docs-drift` needs a deliberate answer (see the `maintaining-docs` skill).
- Never stage `.env` (only `.env.example`), `.claude/ai-log/`, `.claude/settings.local.json`, `.omc/`, or any raw session export. Stage explicit paths, never `git add -A` / `git add .` blind.

## 2. Split into commits

One logical change per commit. Two unrelated areas means two commits, even under time pressure: a webhook fix and a README typo are two commits.

A doc update that describes a code change goes **in the same commit** as that code (DECISIONS / README / `.env.example` / CLAUDE.md). An unrelated doc fix is its own commit.

**AI_LOG.md is a deliverable, not noise.** Before the last commit of a batch, run the `maintaining-ai-log` skill, then commit `AI_LOG.md` alone as `docs(ai-log): …`. Do not leave it unstaged "because it isn't part of this work": the prompts that produced the work are part of it.

## 3. Message format: Conventional Commits

```
type(scope): imperative summary, ≤ 72 chars, no trailing period

Why the change was needed and what invariant it protects, when the
summary does not already say it. Note any test you could not run.

Refs #<issue number>
Co-Authored-By: <the attribution line your harness gives for commits>
```

- **type:** `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `build`, `ci`, `perf`.
- **scope:** the area touched. Use the app or module name once the layout exists (match `git log --oneline` for names already in use); `ai-log`, `skills`, `readme`, `decisions` for docs and tooling. Omit scope only for repo-wide changes.
- No issue key in the subject. The issue goes in the footer as `Refs #N` (one line per issue), right above the attribution line. Commits not tied to an issue (e.g. `docs(ai-log)`) have no `Refs` line.
- Pass multi-line messages with a heredoc (`git commit -F - <<'EOF'`) so the trailer survives. Example: [REFERENCE.md § Commit](REFERENCE.md#commit).

## 4. Push

```bash
git push origin develop
```

## 5. PR: only `develop` → `main`

Open one only when the user asks for a PR or for submission. First check for an open one:

```bash
gh pr list --base main --head develop --state open --json number,url
```

None open → create it with `gh pr create --base main --head develop --title … --body-file -`. The body has six sections in this order: **Summary**, **Issues** (`#N — title` per issue covered; plain references, because closing keywords do not act on a PR into `main`, which is not the default branch), **Commits**, **Verification**, **Invariants touched**, **Merge** (merge commit, never squash or rebase), then the attribution line. Full command with the body template: [REFERENCE.md § Pull request](REFERENCE.md#pull-request).

One open → `gh pr edit <number> --body-file -` with the same shape, covering every commit on the branch.

## 6. Confirm, then report

```bash
gh pr view --json number,state,baseRefName,headRefName,url
```

It must show `state` = `OPEN`, `baseRefName` = `main`, `headRefName` = `develop`. Only then report the URL to the user. A URL printed by `gh pr create` alone is not proof.

## Quick reference

| Question | Answer |
|---|---|
| Where are tasks / tickets? | GitHub Issues: https://github.com/klierik/dropvault-exercise/issues |
| Task N → issue number? | Search by title `Task N:`; numbers differ |
| Link a commit to an issue? | `Refs #N` footer; never `Closes #N` |
| Which branch do I commit on? | `develop`, always |
| PR base? | `main`, head `develop`, only when asked |
| PR already open? | Push updates it; refresh the body |
| Fix + unrelated typo? | Two commits |
| Docs for a code change? | Same commit as the code |
| AI_LOG.md modified? | Curate with `maintaining-ai-log`, own `docs(ai-log)` commit |
| Squash / amend / force-push? | Never |
| Who merges? | The user, with a merge commit |

## Red flags: stop

- `git branch --show-current` is not `develop`.
- `git add -A`, or `.env` / `.claude/ai-log/` in `git diff --cached --name-only`.
- One commit message joining two unrelated changes with "and" or ";".
- `AI_LOG.md` left modified after the batch is committed.
- A PR checklist line saying "pass" for a command you did not run.
- Reaching for `--squash`, `--amend` or `--force` to "tidy" history.
- `Closes`/`Fixes #N` in a commit message, or an issue number taken from "Task N" without searching.
- Looking for a ticket anywhere but GitHub Issues of `klierik/dropvault-exercise`.
