#!/usr/bin/env bash
# check-docs.sh [--final] — check DropVault docs against the maintaining-docs skill.
# Exit: 0 = no errors (warnings allowed), 1 = errors, 2 = usage.
# --final: also require every deliverable and its sections (use before submission).
# Env overrides (tests): CHECK_DOCS_REPO_ROOT (repo dir), CHECK_DOCS_BASE (base ref, default origin/develop).
set -uo pipefail

final=0
case "${1:-}" in
  "") ;;
  --final) final=1 ;;
  *) echo "usage: $(basename "$0") [--final]" >&2; exit 2 ;;
esac

root="${CHECK_DOCS_REPO_ROOT:-$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2>/dev/null)}"
base_ref="${CHECK_DOCS_BASE:-origin/develop}"
[ -d "$root/.git" ] || [ -f "$root/.git" ] || { echo "ERROR not-a-repo $root" >&2; exit 2; }
cd "$root" || exit 2

errors=0; warnings=0
err()  { echo "ERROR $1 $2"; errors=$((errors + 1)); }
warn() { echo "WARN  $1 $2"; warnings=$((warnings + 1)); }

files="$(git ls-files --cached --others --exclude-standard)"   # tracked + untracked, not ignored

# 1. Only the doc set may hold .md files; tooling lives under .claude/.
while IFS= read -r f; do
  case "$f" in
    *.md) ;;
    *) continue ;;
  esac
  [ -e "$f" ] || continue   # deleted, not yet staged
  case "$f" in
    README.md|DECISIONS.md|AI_LOG.md|CLAUDE.md|.claude/*) ;;
    *) err md-outside-set "$f (extend README/DECISIONS/CLAUDE.md instead)" ;;
  esac
done <<< "$files"

# 2. No real env files in git (only *.example).
while IFS= read -r f; do
  case "${f##*/}" in
    .env.example|*.env.example|.env.*.example) ;;
    .env|.env.*|*.env) [ -e "$f" ] && err secret-file "$f (commit only .env.example)" ;;
  esac
done <<< "$files"

# 3. Every env var the code reads is listed in some .env.example.
code_files="$(printf '%s\n' "$files" | grep -E '\.(ts|tsx|js|jsx|mjs|cjs)$' | grep -vE '^\.claude/|(^|/)node_modules/|(^|/)dist/' || true)"
if [ -n "$code_files" ]; then
  used="$(printf '%s\n' "$code_files" | while IFS= read -r f; do [ -e "$f" ] && cat "$f"; done \
    | grep -oE '(process\.env\.|import\.meta\.env\.)[A-Z][A-Z0-9_]*' | sed -E 's/.*\.//' | sort -u)"
  examples="$(printf '%s\n' "$files" | grep -E '(^|/)(\.env\.example|[^/]*\.env\.example|\.env\.[^/]*\.example)$' || true)"
  documented="$(printf '%s\n' "$examples" | while IFS= read -r f; do [ -n "$f" ] && [ -e "$f" ] && cat "$f"; done \
    | grep -oE '^[[:space:]]*#?[[:space:]]*[A-Z][A-Z0-9_]*=' | sed -E 's/[#[:space:]=]//g' | sort -u)"
  for v in $used; do
    case "$v" in NODE_ENV|CI|DEV|PROD|MODE|BASE_URL|SSR) continue ;; esac
    printf '%s\n' "$documented" | grep -qx "$v" || err env-undocumented "$v is read by code but missing from every .env.example"
  done
fi

# 4. CLAUDE.md Status must be replaced once code exists.
if grep -q 'Empty repo, nothing scaffolded' CLAUDE.md 2>/dev/null; then
  if [ "$final" = 1 ]; then err stale-claude-md "CLAUDE.md still says 'Empty repo' (replace Status with layout + commands)"
  elif [ -n "$code_files" ] || [ -e package.json ]; then warn stale-claude-md "code exists but CLAUDE.md Status still says 'Empty repo'"
  fi
fi

# 5. Drift: code changed (uncommitted, or committed but not on base) while no doc did.
changed="$( { git diff --name-only HEAD 2>/dev/null; git ls-files --others --exclude-standard;
              git rev-parse -q --verify "$base_ref" >/dev/null && git diff --name-only "$base_ref"...HEAD; } | sort -u)"
code_hit=0; doc_hit=0
while IFS= read -r c; do
  [ -n "$c" ] || continue
  case "$c" in
    README.md|DECISIONS.md|CLAUDE.md|*.env.example|.claude/rules/*|.claude/skills/verify-dropvault/*) doc_hit=1 ;;
    *.md|.claude/*|.gitignore|*.lock|pnpm-lock.yaml|package-lock.json) ;;
    *) code_hit=1 ;;
  esac
done <<< "$changed"
[ "$code_hit" = 1 ] && [ "$doc_hit" = 0 ] && warn docs-drift "code changed but no doc did — walk the change → doc map in SKILL.md and state which rows you checked"

# 6. Branch: DropVault work happens on develop.
branch="$(git symbolic-ref --short -q HEAD || echo DETACHED)"
[ "$branch" = develop ] || warn branch "on $branch, expected develop"

# 7. --final: every deliverable exists with its required parts.
if [ "$final" = 1 ]; then
  for f in README.md DECISIONS.md AI_LOG.md .claude/skills/verify-dropvault/SKILL.md; do
    [ -s "$f" ] || err missing-deliverable "$f"
  done
  if [ -s DECISIONS.md ]; then
    for topic in 'inventory' 'concurrency' 'reservation' 'webhook' 'late payment' 'cach' 'data store' 'KPI' 'latency' 'scale' 'security' 'AI'; do
      grep -qi "$topic" DECISIONS.md || err decisions-section "DECISIONS.md never mentions '$topic'"
    done
    grep -qiE 'wrong|mistake|incorrect' DECISIONS.md || err decisions-section "DECISIONS.md lacks the case where Claude was wrong"
  fi
  if [ -s README.md ]; then
    grep -qiE '^#+ .*cut' README.md || err readme-section "README.md has no 'What was cut' heading"
    grep -qiE 'login|password|credential' README.md || err readme-section "README.md lists no test logins"
  fi
fi

echo "check-docs: $errors error(s), $warnings warning(s)"
[ "$errors" -eq 0 ]
