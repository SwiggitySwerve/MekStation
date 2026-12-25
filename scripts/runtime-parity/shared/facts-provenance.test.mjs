// Where facts come from: the per-family deriver fingerprints and the facts-meta.json that travels with the facts.
//   node --test scripts/runtime-parity/shared/facts-provenance.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  coreDeriverSha,
  factsMeta,
  factsProvenance,
  familyDeriverSha,
  parseFactsMeta,
} from './facts-provenance.mjs';
import { FACTS_SCHEMA_VERSION } from './facts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

test('provenance names the facts schema version, the core and family shas and the reference sha', () => {
  const p = factsProvenance({
    family: 'battlemechs',
    referenceSha256: 'a'.repeat(64),
  });
  assert.deepEqual(p, {
    factsSchemaVersion: FACTS_SCHEMA_VERSION,
    coreDeriverSha: coreDeriverSha(),
    familyDeriverSha: familyDeriverSha('battlemechs'),
    referenceSha256: 'a'.repeat(64),
  });
  assert.notEqual(
    factsProvenance({ family: 'vehicles', referenceSha256: 'a'.repeat(64) })
      .familyDeriverSha,
    p.familyDeriverSha,
  );
  assert.throws(() =>
    factsProvenance({ family: 'battlemechs', referenceSha256: 'nope' }),
  );
});

test('facts-meta.json round-trips with its family, and a malformed or single-fingerprint one is refused by name', () => {
  const meta = factsMeta({
    measure: 'load',
    family: 'vehicles',
    referenceSha256: 'a'.repeat(64),
  });
  assert.deepEqual(Object.keys(meta), [
    'schemaVersion',
    'measure',
    'family',
    'factsSchemaVersion',
    'coreDeriverSha',
    'familyDeriverSha',
    'referenceSha256',
  ]);
  assert.deepEqual(parseFactsMeta(JSON.stringify(meta)), meta);
  assert.throws(() => parseFactsMeta('{nope'), /not JSON/);
  assert.throws(
    () => parseFactsMeta(JSON.stringify({ ...meta, coreDeriverSha: 'x' })),
    /malformed/,
  );
  assert.throws(
    () => parseFactsMeta(JSON.stringify({ ...meta, extra: 1 })),
    /malformed/,
  );
  const { family: _family, ...noFamily } = meta;
  assert.throws(() => parseFactsMeta(JSON.stringify(noFamily)), /malformed/);
  // The V0 shape (schemaVersion 1, one factsDeriverBlob) is no longer read.
  assert.throws(
    () =>
      parseFactsMeta(
        JSON.stringify({
          schemaVersion: 1,
          measure: 'load',
          family: 'battlemechs',
          factsSchemaVersion: FACTS_SCHEMA_VERSION,
          factsDeriverBlob: '1'.repeat(40),
          referenceSha256: 'a'.repeat(64),
        }),
      ),
    /malformed/,
  );
});
