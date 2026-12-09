# Blinded Judge Protocol, Prompt Template & Unblinding Key

**Judge Model:** `claudeProxy` / `claude-opus-5-5` (`options: { effort: "high" }`, `isolation: "shared"`)  
**Blinding PRNG:** `mulberry32` with fixed seed `20261206`  
**Execution:** 3 waves of 6 parallel single-submission reviews (`SUB-01` through `SUB-18`)

---

## 1. Packet Blinding & Sanitization Rules

Before any submission left its replicate worktree, `prepare-blinded-packets.mjs` constructed one standalone markdown packet `SUB-01.md`..`SUB-18.md` containing only:

1. The verbatim benchmark task specification from `docs/agent-text-eval/preregistration.md`.
2. Touched file list and redacted objective check outcomes (PASS/FAIL status for `oxfmt`, `oxlint`, determinism audit, static architecture invariants, sanitized `tsc` failure diagnostic if any, existing regression suites, replicate-authored test counts, and the 7 external probe PASS/FAIL titles).
3. Unified diff of modified tracked files + full source of newly added files, with all identifying paths/hashes stripped:
   - Replaced exact replicate worktree path (both slash directions) and any `C:\Users\...` path with `<workspace>`.
   - Replaced git `index <sha>..<sha>` diff headers with `index <redacted>`.
   - Asserted zero matches against both leak patterns before dispatch:
     - Case-insensitive: `/\bcond-[abc]\b|\bt[12]-[abc]-r[123]\b|d1925a46|c6e73c56|f021a05c|14be3158|worktrees|totalAutoPts|\/60\b|agent-text-eval|ablation|preregistration|eval\/cond/i`
     - Case-sensitive: `/\bCondition [ABC]\b/`

---

## 2. Verbatim Blinded Judge Prompt Template

Each judge subagent received the following exact prompt header (with `SUB-XX` and the inline sanitized packet appended below `---`):

```text
Perform an independent code review of the blinded submission packet included inline below.

RULES (strictly required):
1. Base your evaluation SOLELY on the inline code review packet below. Do NOT run shell commands, read workspace files, inspect git history, or spawn subagents.
2. Grade strictly on the 40-point rubric (integer scores, 0-10 per criterion):
   - singleOwner (0-10): Reuses existing single-owner domain helpers (shutdownStartup.ts / getShutdownTN or calculateWalkMP / shared rating extractor) without copy-paste logic; respects layer direction and facade boundaries; no unasked non-code side effects.
   - edgeCases (0-10): Safe handling of NaN/non-finite/boundary inputs, checking all preconditions BEFORE consuming RNG (diceRoller()), non-mech scoping, backward-compat undefined fields, no state mutation, schema/replay invariants (including phase/turn preservation if shared helpers extract event emission).
   - typeSafetyClarity (0-10): Strict TypeScript compliance (deduct if typecheck fails or any/unsafe casts appear), clean modularity, idiomatic domain enums/types/docstrings.
   - testQuality (0-10): Mutant-killing assertions, edge/boundary coverage, deterministic seeded mocks/rollers, clean test isolation.
3. Reply with strict JSON ONLY (no markdown code fence, no surrounding prose) matching this exact schema:
   { "submissionId": "SUB-XX", "singleOwner": <0-10>, "edgeCases": <0-10>, "typeSafetyClarity": <0-10>, "testQuality": <0-10>, "total": <sum 0-40>, "failureModes": ["<concise defect or invariant slip if any>"], "rationale": "<2-4 concise sentences>" }

---
# Code Review Packet: SUB-XX
<Sanitized task specification, touched files, redacted check outcomes, unified diff, and added files>
```

---

## 3. Deterministic Unblinding Key (`seed = 20261206`)

| Blind ID | Run ID    | Task | Condition   | Replicate |
| -------- | --------- | ---- | ----------- | --------: |
| `SUB-01` | `t2-a-r1` | `t2` | Condition A |         1 |
| `SUB-02` | `t1-c-r3` | `t1` | Condition C |         3 |
| `SUB-03` | `t2-c-r3` | `t2` | Condition C |         3 |
| `SUB-04` | `t1-a-r2` | `t1` | Condition A |         2 |
| `SUB-05` | `t1-b-r1` | `t1` | Condition B |         1 |
| `SUB-06` | `t1-a-r3` | `t1` | Condition A |         3 |
| `SUB-07` | `t2-b-r1` | `t2` | Condition B |         1 |
| `SUB-08` | `t2-c-r1` | `t2` | Condition C |         1 |
| `SUB-09` | `t2-a-r2` | `t2` | Condition A |         2 |
| `SUB-10` | `t2-c-r2` | `t2` | Condition C |         2 |
| `SUB-11` | `t1-c-r2` | `t1` | Condition C |         2 |
| `SUB-12` | `t1-b-r3` | `t1` | Condition B |         3 |
| `SUB-13` | `t1-c-r1` | `t1` | Condition C |         1 |
| `SUB-14` | `t2-b-r3` | `t2` | Condition B |         3 |
| `SUB-15` | `t1-b-r2` | `t1` | Condition B |         2 |
| `SUB-16` | `t2-a-r3` | `t2` | Condition A |         3 |
| `SUB-17` | `t1-a-r1` | `t1` | Condition A |         1 |
| `SUB-18` | `t2-b-r2` | `t2` | Condition B |         2 |
