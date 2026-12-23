// The deriver fingerprints' one owner: the values the census writes, callable on a bare checkout before npm ci.
//   node --test scripts/runtime-parity/shared/fingerprints.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { factsMeta, factsProvenance } from './facts-provenance.mjs';
import * as provenance from './facts-provenance.mjs';
import { FACT_FAMILIES } from './facts.mjs';
import {
  CORE_DERIVER_FILE,
  coreDeriverSha,
  familyDeriverFile,
  familyDeriverSha,
} from './fingerprints.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Every module specifier a file imports statically (with bindings or bare, for side effects) or re-exports. */
const specifiers = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  return [
    ...text.matchAll(
      /^\s*(?:import|export)\b[^;'"]*?from\s+['"]([^'"]+)['"]/gm,
    ),
    ...text.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm),
  ].map((m) => m[1]);
};

test('fingerprints.mjs and everything it imports use only Node built-ins (no package, so no npm ci needed)', () => {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const spec of specifiers(path.join(here, name))) {
      if (spec.startsWith('./')) visit(spec.slice(2));
      else assert.match(spec, /^node:/, `${name} imports the package ${spec}`);
    }
  };
  visit('fingerprints.mjs');
  assert.deepEqual([...seen].sort(), ['family-names.mjs', 'fingerprints.mjs']);
});

/**
 * What a family deriver (facts-<family>.mjs) may import besides the shared core and Node built-ins. Each entry is a file
 * outside every fingerprint, so a change to it moves no family's facts without a rebaseline: keep the list short and
 * say why. `./rows.mjs` gives `canonicalJson` (the battlemechs loadedMountLosses set members).
 */
const DERIVER_IMPORT_ALLOWLIST = Object.freeze(['./rows.mjs']);

/** Every module specifier in a file, including dynamic import() and require(), so none escapes the check below. */
const allSpecifiers = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  return [
    ...specifiers(file),
    ...[...text.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]),
    ...[...text.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]/g)].map(
      (m) => m[1],
    ),
  ];
};

test('every family deriver imports only the shared core, Node built-ins and the allowlist', () => {
  assert.ok(FACT_FAMILIES.length > 0);
  for (const family of FACT_FAMILIES) {
    const file = familyDeriverFile(family);
    const imports = allSpecifiers(path.join(here, file));
    assert.ok(imports.includes('./facts-core.mjs'), `${file} reads the core`);
    for (const spec of imports)
      assert.ok(
        spec === './facts-core.mjs' ||
          spec.startsWith('node:') ||
          DERIVER_IMPORT_ALLOWLIST.includes(spec),
        `${file} imports ${spec}: a deriver input outside facts-core.mjs and facts-${family}.mjs escapes every fingerprint; move it into one of them or allowlist it with a reason`,
      );
  }
  // A dynamic import and a bare side-effect import are caught too, by both parsers, so the check cannot be sidestepped.
  const probe = path.join(os.tmpdir(), `deriver-probe-${process.pid}.mjs`);
  try {
    fs.writeFileSync(probe, "const m = await import('./other.mjs');\n");
    assert.deepEqual(allSpecifiers(probe), ['./other.mjs']);
    fs.writeFileSync(probe, "import './side-effect.mjs';\n");
    assert.deepEqual(specifiers(probe), ['./side-effect.mjs']);
    assert.deepEqual(allSpecifiers(probe), ['./side-effect.mjs']);
  } finally {
    fs.rmSync(probe, { force: true });
  }
});

test('the shared core imports only zod and Node built-ins: nothing it reads escapes its fingerprint', () => {
  const imports = allSpecifiers(path.join(here, CORE_DERIVER_FILE));
  assert.ok(imports.includes('zod'), `${CORE_DERIVER_FILE} reads zod`);
  for (const spec of imports)
    assert.ok(
      spec === 'zod' || spec.startsWith('node:'),
      `${CORE_DERIVER_FILE} imports ${spec}: a core input outside ${CORE_DERIVER_FILE} escapes every fingerprint; move it into the core`,
    );
});

test("changing one family's deriver moves only that family's fingerprint", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fingerprints-isolation-'));
  try {
    const files = [
      'fingerprints.mjs',
      'family-names.mjs',
      'facts-core.mjs',
      ...FACT_FAMILIES.map(familyDeriverFile),
    ];
    for (const name of files)
      fs.copyFileSync(path.join(here, name), path.join(dir, name));
    const script = `import('./fingerprints.mjs').then((m) => console.log(JSON.stringify({ core: m.coreDeriverSha(), ...Object.fromEntries(${JSON.stringify(FACT_FAMILIES)}.map((f) => [f, m.familyDeriverSha(f)])) })))`;
    const values = () =>
      JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '-e', script], {
          cwd: dir,
          encoding: 'utf8',
        }),
      );
    const before = values();
    for (const family of FACT_FAMILIES) {
      const file = path.join(dir, familyDeriverFile(family));
      const original = fs.readFileSync(file);
      fs.appendFileSync(file, `\n// ${family} edit\n`);
      const after = values();
      fs.writeFileSync(file, original);
      assert.notEqual(after[family], before[family], `${family} moved`);
      for (const key of Object.keys(before))
        if (key !== family)
          assert.equal(after[key], before[key], `${family} edit left ${key}`);
    }
    // The shared core moves the core fingerprint and no family's.
    const core = path.join(dir, 'facts-core.mjs');
    fs.appendFileSync(core, '\n// core edit\n');
    const after = values();
    assert.notEqual(after.core, before.core);
    for (const family of FACT_FAMILIES)
      assert.equal(after[family], before[family], `core edit left ${family}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the fingerprints are the census values: what facts-meta.json and the baseline header carry', () => {
  // facts-provenance re-exports the owner's functions: one hash path.
  assert.equal(provenance.coreDeriverSha, coreDeriverSha);
  assert.equal(provenance.familyDeriverSha, familyDeriverSha);
  for (const family of FACT_FAMILIES) {
    const meta = factsMeta({
      measure: 'load',
      family,
      referenceSha256: 'a'.repeat(64),
    });
    assert.equal(meta.coreDeriverSha, coreDeriverSha(), family);
    assert.equal(meta.familyDeriverSha, familyDeriverSha(family), family);
    const header = factsProvenance({ family, referenceSha256: 'a'.repeat(64) });
    assert.equal(header.coreDeriverSha, coreDeriverSha(), family);
    assert.equal(header.familyDeriverSha, familyDeriverSha(family), family);
  }
});

test('each fingerprint is git hash-object of its file in the checkout', () => {
  for (const [name, value] of [
    ['facts-core.mjs', coreDeriverSha()],
    ...FACT_FAMILIES.map((family) => [
      familyDeriverFile(family),
      familyDeriverSha(family),
    ]),
  ]) {
    const file = path.join(here, name);
    if (fs.readFileSync(file, 'utf8').includes('\r')) continue; // a CRLF checkout: git would hash the CRLF bytes
    assert.equal(
      value,
      execFileSync('git', ['hash-object', file], { encoding: 'utf8' }).trim(),
      name,
    );
  }
});

test('familyDeriverSha refuses a name that is not a family id, and a family with no deriver file', () => {
  assert.throws(() => familyDeriverSha('../facts-core'), /not a family name/);
  assert.throws(() => familyDeriverSha('Vehicles'), /not a family name/);
  // The shared core is not a family: a family named core would fingerprint facts-core.mjs.
  assert.throws(() => familyDeriverSha('core'), /not a family name/);
  assert.throws(() => familyDeriverSha('provenance'), /not a family name/);
  assert.throws(
    () => familyDeriverSha('aerospace'),
    /family aerospace has no deriver \(facts-aerospace\.mjs\)/,
  );
});

test('a bare copy with no node_modules anywhere gives the same values (as before npm ci)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fingerprints-'));
  try {
    for (const name of [
      'fingerprints.mjs',
      'family-names.mjs',
      'facts-core.mjs',
      ...FACT_FAMILIES.map(familyDeriverFile),
    ])
      fs.copyFileSync(path.join(here, name), path.join(dir, name));
    const script = `import('./fingerprints.mjs').then((m) => console.log(JSON.stringify({ core: m.coreDeriverSha(), families: ${JSON.stringify(FACT_FAMILIES)}.map((f) => m.familyDeriverSha(f)) })))`;
    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, NODE_PATH: '' },
      }),
    );
    assert.deepEqual(out, {
      core: coreDeriverSha(),
      families: FACT_FAMILIES.map(familyDeriverSha),
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
