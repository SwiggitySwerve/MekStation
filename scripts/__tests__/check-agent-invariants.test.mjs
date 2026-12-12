import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { auditAgentInvariants } from '../qc/check-agent-invariants.mjs';

const tempDirs = [];

function createTempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-agent-inv-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-agent-invariants planted-violation & real-tree proof', () => {
  it('passes cleanly on the real MekStation repository tree', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..', '..');
    const result = auditAgentInvariants({ root: repoRoot });
    assert.equal(
      result.ok,
      true,
      `Expected 0 violations on real tree, got:\n${result.violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.message}`).join('\n')}`,
    );
  });

  it('rejects src/app directory and next/navigation imports (no-app-router)', () => {
    const dir = createTempRepo({
      'src/app/page.tsx': 'export default function Page() { return null; }\n',
      'src/components/Nav.tsx':
        "import { useRouter } from 'next/navigation';\nexport const x = useRouter;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    const rules = result.violations.filter((v) => v.rule === 'no-app-router');
    assert.equal(rules.length, 2);
  });

  it('rejects SQLite/fs/server runtime imports in browser components while allowing import type', () => {
    const dir = createTempRepo({
      'src/components/Good.tsx':
        "import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';\nexport type T = IMatchStore;\n",
      'src/components/BadSqlite.tsx':
        "import Database from 'better-sqlite3';\nexport const db = Database;\n",
      'src/pages/BadServer.tsx':
        "import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';\nexport const h = ServerMatchHost;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter(
        (v) => v.rule === 'no-server-runtime-imports-in-browser',
      ).length,
      2,
    );
  });

  it('rejects React/Zustand/component imports in multiplayer server and API helpers', () => {
    const dir = createTempRepo({
      'src/lib/multiplayer/server/BadHost.ts':
        "import { useState } from 'react';\nexport const x = useState;\n",
      'src/pages-modules/api/BadApi.ts':
        "import { useGameplayStore } from '@/stores/useGameplayStore';\nexport const y = useGameplayStore;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter((v) => v.rule === 'no-browser-imports-in-server')
        .length,
      2,
    );
  });

  it('enforces validation layer direction types -> utils -> services', () => {
    const dir = createTempRepo({
      'src/types/validation/BadType.ts':
        "import { helper } from '@/utils/validation/helper';\nexport const h = helper;\n",
      'src/utils/validation/BadUtil.ts':
        "import { svc } from '@/services/validation/svc';\nexport const s = svc;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter((v) => v.rule === 'validation-layer-direction')
        .length,
      2,
    );
  });

  it('rejects @/ or ../src/ imports in new e2e specs', () => {
    const dir = createTempRepo({
      'e2e/new-leak.spec.ts':
        "import { Foo } from '@/services/Foo';\nexport const x = Foo;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(result.violations[0].rule, 'no-e2e-app-imports');
  });

  it('rejects ambient Math.random() in src/engine/', () => {
    const dir = createTempRepo({
      'src/engine/BadEngine.ts':
        'export function roll() { return Math.random(); }\n',
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter((v) => v.rule === 'no-unseeded-engine-random')
        .length,
      1,
    );
  });

  it('rejects wall-clock budgets that PR unit shards can run, and allows gated or perf-lane ones', () => {
    const timed = (bound) =>
      `const start = Date.now();\nwork();\nconst elapsed = Date.now() - start;\nconst avg = elapsed / 10;\n${bound}\n`;
    const dir = createTempRepo({
      // Flagged: helper loaded by an ordinary unit test, plus a direct one.
      'src/sim/__tests__/gen.test.ts': "import './gen.chunk.test-helpers';\n",
      'src/sim/__tests__/gen.chunk.test-helpers.ts': `it('budget', () => {\n${timed('expect(avg).toBeLessThan(10);')}});\n`,
      'src/sim/__tests__/hr.test.ts':
        "it('hr', () => {\nconst t0 = process.hrtime.bigint();\nconst t1 = process.hrtime.bigint();\nexpect(Number(t1 - t0) / 1e6).toBeLessThanOrEqual(5);\n});\n",
      // Allowed: perfIt and if gates declared from the perf env vars.
      'src/sim/__tests__/gated.test.ts': [
        "const perfIt = process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true' ? it : it.skip;",
        "const assertBudget = process.env.SIMULATION_PERF_ASSERTIONS === 'true';",
        `perfIt('a', () => {\n${timed('expect(elapsed).toBeLessThan(10);')}});`,
        `it('b', () => {\n${timed('if (assertBudget) expect(avg).toBeLessThan(10);')}});`,
        'const derived = Boolean(process.env.X_BUDGET_MS) || assertBudget;',
        `it('d', () => {\n${timed('if (derived) expect(avg).toBeLessThan(10);')}});`,
        "it('c', () => { expect(run().durationMs).toBeGreaterThan(-1); });",
      ].join('\n'),
      // Allowed: only perf-sensitive test files load this helper.
      'src/simulation/__tests__/integration.test.ts':
        "import './integration.chunk.test-helpers';\n",
      'src/simulation/__tests__/integration.chunk.test-helpers.ts': `it('slow', () => {\n${timed('expect(elapsed).toBeLessThan(10);')}});\n`,
      // Not a measurement: timestamp bracketing and earlier timestamps.
      'src/sim/__tests__/stamps.test.ts':
        "it('s', () => {\nconst before = Date.now();\nconst sent = Date.now() - 50;\nconst after = Date.now();\nexpect(stamp()).toBeLessThanOrEqual(after);\nexpect(sent).toBeLessThan(before);\n});\n",
    });
    const result = auditAgentInvariants({ root: dir, postPrune: false });
    const hits = result.violations
      .filter((v) => v.rule === 'no-ungated-wall-clock-budgets')
      .map((v) => `${v.file}:${v.line}`);
    assert.deepEqual(hits.sort(), [
      'src/sim/__tests__/gen.chunk.test-helpers.ts:6',
      'src/sim/__tests__/hr.test.ts:4',
    ]);
  });

  it('rejects legacy imports, forbidden ServiceImpl/V2 suffixes, and production test-reset hooks', () => {
    const dir = createTempRepo({
      'src/services/BadServiceImpl.ts':
        "import { x } from '@/types/systemComponents';\nimport { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';\nexport class FooV2 { run() { _resetDefaultMatchStore(); return x; } }\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    const matches = result.violations.filter(
      (v) => v.rule === 'no-legacy-paths-and-suffixes',
    );
    assert.ok(
      matches.length >= 4,
      `Expected >= 4 legacy/suffix/hook violations, got ${matches.length}`,
    );
  });

  it('rejects root src/ or react imports inside desktop/electron and desktop/services', () => {
    const dir = createTempRepo({
      'desktop/electron/badMain.ts':
        "import { something } from '../../src/lib/foo';\nexport const x = something;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(result.violations[0].rule, 'desktop-no-root-browser-imports');
  });

  it('rejects external workflow bleed and broken backticked paths in AGENTS.md', () => {
    const dir = createTempRepo({
      'AGENTS.md': 'See `src/does/not/exist.ts` for details.\n',
      'src/bleed.ts':
        '// Check Open Brain before deploying.\nexport const x = 1;\n',
    });
    const result = auditAgentInvariants({ root: dir, postPrune: true });
    assert.equal(result.ok, false);
    assert.ok(
      result.violations.some((v) => v.rule === 'agent-doc-path-integrity'),
    );
    assert.ok(
      result.violations.some((v) => v.rule === 'no-external-workflow-bleed'),
    );
  });

  it('rejects reintroduced deprecated clutter by default and allows subdirectory AGENTS.md', () => {
    const dir = createTempRepo({
      'AGENTS.md': '# Root instructions\n',
      '.cursorrules': '# stale rules\n',
      'src/engine/AGENTS.md': '# domain guide\n',
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    const clutter = result.violations.filter(
      (v) => v.rule === 'no-legacy-agent-clutter',
    );
    assert.deepEqual(
      clutter.map((v) => v.file),
      ['.cursorrules'],
    );
  });

  it('rejects a reintroduced docs/plans file', () => {
    const dir = createTempRepo({ 'docs/plans/new-plan.md': '# plan\n' });
    const result = auditAgentInvariants({ root: dir });
    assert.deepEqual(
      result.violations
        .filter((v) => v.rule === 'no-legacy-agent-clutter')
        .map((v) => v.file),
      ['docs/plans'],
    );
  });

  it('ignores git-ignored leftovers under a banned path', () => {
    const dir = createTempRepo({
      '.gitignore': '.opencode/node_modules/\n.opencode/package.json\n',
      '.opencode/package.json': '{}\n',
      '.opencode/node_modules/pkg/index.js': 'module.exports = 1;\n',
    });
    const result = auditAgentInvariants({ root: dir });
    assert.ok(
      !result.violations.some((v) => v.rule === 'no-legacy-agent-clutter'),
      result.violations.map((v) => `${v.file} [${v.rule}]`).join('\n'),
    );
  });

  it('skips the clutter ban when postPrune is false', () => {
    const dir = createTempRepo({ '.cursorrules': '# stale rules\n' });
    const result = auditAgentInvariants({ root: dir, postPrune: false });
    assert.ok(
      !result.violations.some((v) => v.rule === 'no-legacy-agent-clutter'),
    );
  });
});
