# Commit and PR: examples

Examples for the steps in [SKILL.md](SKILL.md). The steps win if the two ever disagree.

## Commit

A multi-line commit passed through a heredoc, so the body, the `Refs` footer and the attribution trailer survive. `#27` stands for the issue the commit belongs to. Use the attribution line your harness gives.

```bash
git commit -F - <<'EOF'
fix(webhooks): reject payloads with a tampered signature

Compare HMACs with timingSafeEqual over the raw body; a parsed-and-
reserialized body never matched. Unsigned or tampered webhooks now
change nothing (CLAUDE.md invariant).

Refs #27
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

## Pull request

Create the `develop` → `main` PR. Replace every `<…>` with real content; list issues as plain `#N` references (no `Closes`); the Verification section lists only commands you actually ran. For an already open PR, send the same body to `gh pr edit <number> --body-file -`.

```bash
gh pr create --base main --head develop \
  --title "<what this batch delivers>" \
  --body-file - <<'EOF'
## Summary
<2–5 bullets: what changed and why>

## Issues
<one line per issue covered: #N — issue title>

## Commits
<output of: git log --oneline origin/main..develop>

## Verification
<each command you actually ran, with its result: tests, proof tests, check-docs>

## Invariants touched
<which CLAUDE.md invariants this affects and how it is proven, or "none">

## Merge
Merge with a merge commit. Do not squash or rebase: the granular history is part of the review.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
```
