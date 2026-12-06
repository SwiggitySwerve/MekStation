import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

const repoRoot = path.resolve(import.meta.dirname, '..', '..');
const oxlintConfig = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
);

const tempDirs = [];

function runOxlintWithTempOverride(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-oxlint-rules-'));
  tempDirs.push(dir);
  const cfgPath = path.join(dir, '.oxlintrc.json');
  const testConfig = {
    ...oxlintConfig,
    ignorePatterns: [],
  };
  fs.writeFileSync(cfgPath, JSON.stringify(testConfig, null, 2), 'utf8');

  const filePaths = [];
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    filePaths.push(full);
  }

  try {
    const stdout = execFileSync(
      process.execPath,
      [
        path.join(repoRoot, 'node_modules/oxlint/bin/oxlint'),
        '-c',
        cfgPath,
        ...filePaths,
      ],
      { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { status: 0, output: stdout };
  } catch (err) {
    return {
      status: err.status ?? 1,
      output: `${err.stdout ?? ''}\n${err.stderr ?? ''}`,
    };
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('oxlint no-restricted-imports architecture rules', () => {
  it('fails red on planted boundary violations across browser, server, and validation layers', () => {
    const res = runOxlintWithTempOverride({
      'src/components/BadNav.tsx':
        "import { useRouter } from 'next/navigation';\nexport const x = useRouter;\n",
      'src/pages/BadDb.tsx':
        "import Database from 'better-sqlite3';\nexport const db = Database;\n",
      'src/lib/multiplayer/server/BadServerUi.ts':
        "import { useState } from 'react';\nexport const s = useState;\n",
      'src/types/validation/BadType.ts':
        "import { foo } from '@/utils/validation/foo';\nexport const f = foo;\n",
      'src/utils/validation/BadUtil.ts':
        "import { bar } from '@/services/validation/bar';\nexport const b = bar;\n",
    });

    assert.notEqual(res.status, 0);
    assert.match(res.output, /no-restricted-imports/);
    assert.match(res.output, /next\/navigation/);
    assert.match(res.output, /better-sqlite3/);
    assert.match(res.output, /react/);
    assert.match(res.output, /@\/utils\/validation\/foo/);
    assert.match(res.output, /@\/services\/validation\/bar/);
  });

  it('allows valid type-only imports from server types inside browser components', () => {
    const res = runOxlintWithTempOverride({
      'src/components/GoodTypeOnly.tsx':
        "import type { IMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';\nexport type Good = IMatchStore;\n",
    });

    assert.equal(res.status, 0, res.output);
  });
});
