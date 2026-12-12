# Repository Context-Debloat Evaluation & Deterministic Cleanup Scorecard

- **Date:** 2026-12-12
- **Branch:** `t3/context-debloat-cleanup`
- **Base Commit:** `612b2facac049c1ea2db731b0b80e81479ab2ee4`
- **Post-Cut Commit (measured):** `e501c98bc8353ec689514b63765c46edbd6bc42b`
- **Protocol:** `context-debloat` skill (Steps 1, 2, and 7 — inventory, classification, deterministic cleanup, reference verification, separate revertible commits)
- **Prior Rounds on `main`:** Round 1 (`aee1bab14`, `docs/agent-text-eval/`) and Round 2 (`2af66cf29`, `docs/agent-text-eval-2/`)

---

## 1. Scope & Evaluation Limitations

### Blinded Ablation Limitation (Steps 3–6 Not Run)

The `context-debloat` skill's blinded A/B/C ablation (Steps 3–6: `debloat.py stage`, `freeze`, `ablate.py run --agent-cmd ...`, `probe`, `audit`, `decide`, plus cross-family judge grading) **was not executed in this pass** because this evaluation ran under explicit single-agent constraints:

1. No nested subagents or external CLI agent calls (`claude`, `codex`, etc.).
2. No new checkouts / staged condition repos.
3. Shared-machine constraint prohibiting unscheduled heavy local Jest/Playwright/build runs.

Accordingly, **every deletion and trim in this pass is a deterministic Step 2 cleanup (unevaluated by new blinded trials)**: limited strictly to unreferenced stale scratchpads, stale/superseded instructions, prose restating mechanically enforced checks (`scripts/qc/check-agent-invariants.mjs`, `.oxfmtrc.json`, `.oxlintrc.json`), and verified dead references. No active OpenSpec requirements, historical evidence, app code, fixtures, generated data, or tests were modified.

---

## 2. Before vs. After Measurements

Measured with `debloat.py inventory --traces ~/.claude-harness/traces` on base `612b2faca` (`before.json`) vs. post-cut `e501c98bc` (`after.json`):

| Metric | Before (`612b2faca`) | After (`e501c98bc`) | Delta | % Change |
| --- | ---: | ---: | ---: | ---: |
| Agent-text files scanned | 3,840 | 3,794 | **-46** | -1.2% |
| **Always-loaded (`AGENTS.md`)** | 14,872 B (~3,718 tok) | **9,575 B** (~2,394 tok) | **-5,297 B** | **-35.6%** |
| **On-demand (`**/AGENTS.md`)** | 21,374 B (~5,344 tok) | **4,604 B** (~1,151 tok) | **-16,770 B** | **-78.5%** |
| **Combined active agent context** | **36,246 B** (~9,062 tok) | **14,179 B** (~3,545 tok) | **-22,067 B** | **-60.9%** |
| Passive markdown bytes | 28,866,139 B | 28,477,735 B | **-388,404 B** | -1.3% |
| **Total agent-text bytes** | **28,902,385 B** | **28,491,914 B** | **-410,471 B** (~102.6K tok) | -1.4% |
| Dead path references (raw scanner) | 806 | 780 | -26 net (-48 removed, +22 frozen-history) | — |
| Live-doc dead refs introduced | — | **0** | **0** | — |
| Dead npm commands | 22 | 21 | **-1** | — |
| Duplicated paragraphs | 234 | 232 | -2 | — |

_Accounting notes:_
- Of the 9,575 B remaining in always-loaded `AGENTS.md`, ~6.1 KB is the 15 Working Invariants (1–15 including 5a), verified byte-for-byte identical to `612b2faca`.
- Of the 48 removed dead refs reported by the raw inventory diff, **44** were eliminated by our cuts/fixes (30 in deleted `.sisyphus/notepads/`, 7 in deleted `src/VALIDATION.md` + `src/simulation/README.md`, 7 fixed in active docs); the remaining 4 were `node_modules/*` mentions in historical reviews that resolved once the local `node_modules` junction was linked.
- All 22 newly-flagged dead refs in the raw diff occur exclusively inside frozen historical records (`docs/agent-text-eval/`, `docs/agent-text-eval-2/`, and three dated Oct 2026 reviews in `docs/audits/`) that cite files deleted in Commits 2 and 3. Zero live files gained any dead reference.

### On-Demand Files Remaining (All 7 Had `reads=0` in `~/.claude-harness/traces`)

| File | Before | After | Disposition & Rationale |
| --- | ---: | ---: | --- |
| `AGENTS.md` (always) | 14,872 B (157 L) | 9,575 B (65 L) | Trimmed stale header, tree, stale `CODE MAP`, dead `.cursorrules` refs, and mechanically-enforced duplicates; preserved all 15 Working Invariants verbatim + unique operational/safety notes. |
| `openspec/AGENTS.md` | 3,275 B (54 L) | 2,014 B (17 L) | Kept & trimmed — actively referenced by `docs/CONTRIBUTING.md`, `docs/README.md`, `docs/overview.md`; updated 2026-12-10 (`60fe35c85`); retains all `.ledger.json`, `.sessions/`, and pinned `tools/openspec/run.mjs 1.5.0` rules. |
| `scripts/AGENTS.md` | 4,303 B (63 L) | 1,834 B (13 L) | Kept & trimmed — referenced by `scripts/__tests__/mm-data-check-assets.test.ts:127` and `.gitignore:46`; retains every unique script/QC/asset operational constraint. |
| `src/components/AGENTS.md` | 2,569 B (47 L) | 756 B (7 L) | Kept & trimmed — referenced by `src/lib/multiplayer/client/previewGmCombatRewind.ts:4` (app code out of scope); removed stale `1,448 files` count and generic filler while keeping the cited no-fetch rule, `GlobalStyleProvider`, tokens, and a11y rules. |
| `src/pages/AGENTS.md` | 2,645 B (46 L) | Deleted | 0 live refs; stale counts (2026-07-27); duplicates root `AGENTS.md` + `no-app-router` / `no-server-runtime-imports-in-browser`. |
| `src/pages-modules/AGENTS.md` | 2,632 B (47 L) | Deleted | 0 live refs; stale count (2026-07-27); duplicates root `AGENTS.md` + `no-browser-imports-in-server`. |
| `desktop/AGENTS.md` | 2,542 B (44 L) | Deleted | 0 live refs outside frozen planning JSON; duplicates `desktop/package.json` + `desktop-no-root-browser-imports`; unique operational notes folded into root `AGENTS.md`. |
| `e2e/AGENTS.md` | 3,408 B (46 L) | Deleted | 0 live refs outside frozen planning JSON; duplicates `e2e/TESTING_CHECKLIST.md` + `no-e2e-app-imports`; unique operational traps folded into `e2e/TESTING_CHECKLIST.md` and root `AGENTS.md`. |

---

## 3. Separate Local Commits (Revertible by Cut Set)

| # | Commit SHA | Summary | Scope & Evidence |
| --- | --- | --- | --- |
| 1 | `86e08c298490fdca7b9eb9e6fa2f93848f75e4e6` | `chore(context): delete stale .sisyphus drafts and notepads` | Deleted 36 files (9,115 lines, 363,675 B) last touched Jan–Feb 2026, ignored by `.gitignore` (`.sisyphus/*`), carrying 30 dead refs and 1 dead command. Preserved `.sisyphus/evidence/` untouched. `debloat.py refs` exit 0. |
| 2 | `2cd9ed9aa8e5266642f8d17e019e7b8177ab7960` | `chore(context): delete stale unreferenced docs and OpenSpec snapshots` | Deleted 6 files (24,498 B, 7 dead refs): `src/VALIDATION.md` (6 dead refs; enforced by `validation-layer-direction`), `src/simulation/README.md` (stale v0.1.0 + 1 dead ref), `src/stores/README.md` (restates code/root), `openspec/VALIDATION_FINDINGS_SUMMARY.md` & `openspec/VIOLATIONS_REPORT.md` (stale 2026-06-30 snapshots with broken `openspec.cmd`), and `docs/FILE_MODULARITY_SPEC.md` (generic line-target prose with 0 code/CI consumers). Updated live referrers in the same commit. `debloat.py refs` exit 0. |
| 3 | `06dc6547df5ed414ac8ff488edcb349852d5f81e` | `chore(context): delete unreferenced subdir AGENTS.md files and trim remaining three` | Deleted 4 unreferenced subdir `AGENTS.md` files (11,227 B on-demand), trimmed remaining 3 (`src/components/AGENTS.md`, `scripts/AGENTS.md`, `openspec/AGENTS.md`), and preserved unique E2E traps in `e2e/TESTING_CHECKLIST.md`. `debloat.py refs` exit 0. |
| 4 | `64e81b971720d824eed1b01eb115c2a35524df54` | `chore(context): trim root AGENTS.md while preserving all 15 working invariants` | Reduced always-loaded `AGENTS.md` from 14,872 B (157 L) to 9,575 B (65 L) (-35.6%). Removed stale 2026-07-27 header, directory tree, stale `CODE MAP` ref counts, dead `.cursorrules` refs, and mechanically-enforced prose duplicates; preserved all 15 Working Invariants verbatim + unique operational/safety rules. |
| 5 | `e501c98bc8353ec689514b63765c46edbd6bc42b` | `docs(context): fix dead references and stale instructions in active docs` | Updated 11 active docs: stripped deprecated PostgreSQL / `mekstation-app/data` sections from `scripts/megameklab-conversion/README.md`; fixed broken local home path & wrong known-limitations path in `scripts/swarm-configs/smoke/README.md`; fixed `openspec/project.md` -> `openspec/config.yaml` in `openspec/templates/TEMPLATE_GUIDE.md`; repointed 4 archived OpenSpec paths (`force-status.rules.md`, `pilot-status.rules.md`, `gm-two-player-campaign.md`, `public/sprites/mechs/README.md`); aligned `docs/development/coding-standards.md` with `.oxfmtrc.json` (`printWidth: 80`), `logger`, and actual pre-commit checks; fixed stale counts/paths in `docs/README.md`, `docs/development/getting-started.md`, and `docs/overview.md`. |

---

## 4. Verification Results

All checks ran after Commit 5 (`e501c98bc`) with pre-commit hooks enabled on every commit (no `--no-verify`, no `npm install`/`npm ci`; used `node_modules` junction to `E:/Projects/Personal/MekStation/node_modules`):

1. **Reference Integrity (`debloat.py refs`):**
   - Command: `python .../debloat.py refs --repo <worktree> --ignore "docs/agent-text-eval/**" "docs/agent-text-eval-2/**" "docs/audits/**" "openspec/planning/**" "public/data/**" --files <all 46 deleted files>`
   - Result: **`no live references to 46 files`** (exit 0).
2. **Architecture & Agent-Doc Path Invariants (`scripts/qc/check-agent-invariants.mjs`):**
   - Result: **`[qc:agent-invariants] Passed (9519 files checked, 0 violations).`** (exit 0).
3. **Agent-Invariant Test Suite (`node --test scripts/__tests__/check-agent-invariants.test.mjs`):**
   - Result: **`25 passed, 0 failed`** (exit 0).
4. **Working Invariants Verbatim Check:**
   - Programmatic byte-for-byte comparison of Working Invariants 1–15 (including 5a) in `AGENTS.md` vs. `612b2faca:AGENTS.md`: **exact match**.
5. **Pre-Commit Formatting (`oxfmt` via `.husky/pre-commit`):**
   - Every commit passed `.husky/pre-commit` cleanly with zero hook bypasses.
6. **Out-of-Scope Boundary Verification (`git diff --name-only 612b2faca..e501c98bc`):**
   - Zero changes to app code (`*.ts`, `*.tsx`, `*.js`, `*.mjs`), fixtures, generated data (`public/data/`), OpenSpec canonical specs (`openspec/specs/`), historical evidence (`docs/audits/`, `.audit/`, `.sisyphus/evidence/`, `playtest/`, `openspec/changes/archive/`), or tests.

---

## 5. Deliberately Preserved Assets & Follow-Up Opportunities

- **Preserved historical evidence:** `docs/audits/**`, `.audit/**` (May 2026 visual audit + screenshots), `.sisyphus/evidence/**` (whitelisted in `.gitignore`, cited by audits and roadmap receipts), `playtest/**` (append-only UAT ledgers), `openspec/changes/archive/**`, `openspec/planning/**`, `openspec/.sessions/**`, `docs/agent-text-eval/**`, and `docs/agent-text-eval-2/**`.
- **Preserved active OpenSpec & pinned-Java provenance docs:** `openspec/specs/**`, `openspec/changes/**` (active), and all pinned-provenance `*RULES.md` files under `src/` and `scripts/` (per Working Invariant 3).
- **Preserved test-locked / code-cited docs (out-of-scope follow-ups):**
  - `campaign-save-loss/PR1-BODY.md` (13,116 B, 2 dead refs): cited by comment in `e2e/campaign-crash-window-flush.spec.ts:180`. Can be deleted in a separate PR once that test comment is updated.
  - `src/components/AGENTS.md` (now 756 B) and `scripts/AGENTS.md` (now 1,834 B): cited by `src/lib/multiplayer/client/previewGmCombatRewind.ts:4` and `scripts/__tests__/mm-data-check-assets.test.ts:127`. Can be retired completely if those two comments are updated in a code/test PR.
  - `docs/development/coverage-analysis.md` (9,786 B, 4 dead refs): target path of `scripts/analysis/coverage-analysis.js:21`; left untouched pending script/owner decision.
  - `src/simulation/known-limitations.md`: test-locked by `knownLimitations.test.ts`; left untouched.
  - **Future Codex A/B/C ablation (Steps 3–6):** Root `AGENTS.md` (now 9.6 KB) was left untested in Round 2 because Claude Code does not autoload `AGENTS.md`; a future blinded Codex ablation can test whether further root sections outside the 15 Working Invariants earn their tokens.
