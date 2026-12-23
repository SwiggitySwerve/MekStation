import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { staticImportClosure } from './test-helpers/import-closure.mjs';

function assertNoInstallClosure(entry, root = process.cwd()) {
  return staticImportClosure(entry, {
    root,
    inspectSpecifier: (specifier, file) => {
      assert.equal(
        typeof specifier,
        'string',
        `${file}: no-install workflow cannot resolve a computed module specifier`,
      );
      if (!specifier.startsWith('.'))
        assert.ok(
          specifier.startsWith('node:') && isBuiltin(specifier),
          `${file}: no-install workflow cannot load ${specifier}`,
        );
    },
  });
}

test('reconciliation static closure needs no install: only relative modules and node built-ins', () => {
  const closure = assertNoInstallClosure('scripts/ci/budget-reconcile.mjs');
  for (const file of [
    'scripts/ci/budget-approval.mjs',
    'scripts/ci/budget-config.mjs',
    'scripts/lib/statistics.mjs',
    'scripts/ci/garden-approval.mjs',
  ])
    assert.ok(closure.has(file), file);
});

test('no-install closure rejects package imports, dynamic imports and require calls in transitive files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-no-install-'));
  try {
    fs.writeFileSync(path.join(root, 'entry.mjs'), "import './peer.mjs';");
    for (const source of [
      "import 'zod';",
      "await import('zod');",
      "require('zod');",
    ]) {
      fs.writeFileSync(path.join(root, 'peer.mjs'), source);
      assert.throws(
        () => assertNoInstallClosure('entry.mjs', root),
        /peer.mjs: no-install workflow cannot load zod/,
      );
    }
    for (const source of ['await import(name);', 'require(name);']) {
      fs.writeFileSync(path.join(root, 'peer.mjs'), source);
      assert.throws(
        () => assertNoInstallClosure('entry.mjs', root),
        /computed module specifier/,
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the closure walker rejects relative imports that leave the repository root or enter node_modules', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-closure-'));
  try {
    const root = path.join(workspace, 'repo');
    fs.mkdirSync(path.join(root, 'scripts', 'node_modules', 'pkg'), {
      recursive: true,
    });
    // Both targets exist and parse, so only the containment rule can reject them.
    fs.writeFileSync(path.join(workspace, 'outside.mjs'), 'export {};');
    fs.writeFileSync(
      path.join(root, 'scripts', 'node_modules', 'pkg', 'index.mjs'),
      'export {};',
    );
    for (const [specifier, message] of [
      ['../../outside.mjs', /outside the repository root/],
      ['./sub/../../../outside.mjs', /outside the repository root/],
      ['./node_modules/pkg/index.mjs', /inside node_modules/],
    ]) {
      fs.writeFileSync(
        path.join(root, 'scripts', 'entry.mjs'),
        `import '${specifier}';`,
      );
      assert.throws(
        () => staticImportClosure('scripts/entry.mjs', { root }),
        message,
        specifier,
      );
    }
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

// Pull requests whose merge ref predates 2026-12-22 still check out these paths
// from main and import budget-approval.mjs in their Lint and Test job.
test('the sparse set older runs check out from main covers every static import of the validator', () => {
  const patterns = ['scripts/ci', 'scripts/lib/statistics.mjs'];
  const closure = staticImportClosure('scripts/ci/budget-approval.mjs');
  assert.ok(closure.has('scripts/lib/statistics.mjs'));
  for (const file of closure)
    assert.ok(
      patterns.some(
        (pattern) => file === pattern || file.startsWith(`${pattern}/`),
      ),
      `Static import missing from sparse checkout: ${file}`,
    );
});
