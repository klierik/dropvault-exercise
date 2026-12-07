---
name: maintaining-ai-log
description: Use when creating, appending to, or reviewing AI_LOG.md in DropVault — at the end of a work session, before a commit or push, before submission, or when the user asks what goes into AI_LOG, how to log prompts, or whether a prompt or paste is safe to publish.
---

# Maintaining AI_LOG.md

## Why it exists

The brief requires `AI_LOG.md`: "the main prompts you gave Claude, word for word and in order". Reviewers use it as proof of AI-driven work and compare it to the commit history. The repo is public, so everything in it is published permanently in git history.

## Source of truth

A `UserPromptSubmit` hook (`.claude/hooks/capture-prompt.mjs`) appends every prompt, verbatim, to `.claude/ai-log/raw-prompts.jsonl` (gitignored, one JSON object per line: `ts`, `session`, `prompt`).

- Copy prompt text from that file. Never retype a prompt from memory or from the conversation summary: memory paraphrases, and a summary may have truncated a paste.
- If a prompt is missing from the capture (it predates the hook, or came from another repo or tool), write it from the user's own copy and mark the entry `source: reconstructed`.
- Shell lines the user ran with `!` are not captured and are not prompts. Record them as one plain line under the session (`Shell (user): git init`), never as a numbered prompt.

## Procedure

1. Read `AI_LOG.md` and find the last logged entry (its `ts`).
2. Read `raw-prompts.jsonl` from after that `ts` onward.
3. For each prompt, in order, append one entry in the shape below. Skip only bare acknowledgements with no instruction in them (`ok`, `так`, `yes`, `go`); everything that steers the work is "main".
4. Run the redaction check (below) on every new entry, including pasted blocks.
5. Never rewrite earlier entries. The only allowed edit to an old entry is adding a redaction.
6. Report to the user: how many entries you added, every redaction (what kind and why), and every `reconstructed` entry.

## Entry shape

````markdown
## Session N — YYYY-MM-DD · <one-line topic>

### N.M · HH:MM UTC
```text
<prompt, byte-for-byte: original language, typos, slash command and arguments kept>
```
→ <one English line: what this prompt made Claude produce or decide>
````

- Time is the capture `ts` in UTC, as stored; do not convert it.
- Keep the prompt in its original language. Do not translate it, fix typos or reformat it; the `→` line is where English and context go.
- Pasted material: keep it whole, inside the prompt block. If it is long (over ~30 lines), keep the prompt's own words in the block and move the paste into a `<details><summary>Pasted: <source>, N lines</summary>` block right after it. Name the source when known (e.g. "answer from another AI model", "error log").
- Use `text` code fences; if the prompt itself contains three backticks, use a four-backtick fence.

## Redaction check

The repo is public. Replace these with a marker; never delete them silently:

| Found in a prompt or paste | Replace with |
|---|---|
| Email address, or a path that contains one or a person's name | `[redacted: personal path]` / `[redacted: email]` |
| Name of the user's own product, a current or former employer, a client, or a project or case study outside DropVault | `[redacted: other project]` |
| Token, key, password, cookie, internal URL or hostname | `[redacted: secret]` |
| Real name of a third person | `[redacted: name]` |

The marker keeps the line honest: it shows exactly where the text differs from what was typed. Redaction is the only change allowed to a verbatim prompt. In auto mode, apply redactions and list them in the report; the user can lift any of them.

Not redacted: the brief's own words, DropVault names and code, public library and model names (React, NestJS, Claude, ChatGPT).

## Common mistakes

| Mistake | Fix |
|---|---|
| Masking only the email but publishing "Marketloop (your product)" or a CV case name | Every name outside DropVault gets `[redacted: other project]` |
| Paraphrasing or truncating a paste because only its start was visible | Copy the full text from `raw-prompts.jsonl`; mark `source: reconstructed` if it is not there |
| "Tidying" the user's typos or translating to English | Prompt stays byte-for-byte; context goes in the `→` line |
| Numbering `! git init` as a prompt | `Shell (user): …` line |
| Committing `.claude/ai-log/` or a raw session export | Both may contain private pastes; only curated `AI_LOG.md` is committed |
