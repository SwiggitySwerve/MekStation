/** The historical entries of the MegaMek BV cache stay byte for byte as they were recorded. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import removedIds from '../../packages/engine/src/services/units/__tests__/fixtures/battleMechRemovedIds.json';

const CACHE = path.join(__dirname, '../data-migration/megamek-bv-cache.json');
const HISTORICAL =
  'd1d1fb04ee0536ccadb7090470f4ffecf6b314f91310485018f96ea24346773f';

/** One entry of `entries` as written: its quoted id and an object without inner objects. */
const ENTRY = /"((?:[^"\\]|\\.)*)"\s*:\s*\{[^{}]*\}/g;

function readCache(text: string) {
  const { entries } = JSON.parse(text) as {
    readonly entries: Readonly<Record<string, { readonly source?: string }>>;
  };
  const start = text.indexOf('{', text.search(/^ {2}"entries": /m)) + 1;
  const raw = [...text.slice(start).matchAll(ENTRY)].map(
    ([entry, key = '']) => [JSON.parse(`"${key}"`) as string, entry] as const,
  );
  expect(raw.map(([id]) => id)).toStrictEqual(Object.keys(entries));
  const historical = raw
    .filter(
      ([id]) =>
        !removedIds.includes(id) &&
        !entries[id]?.source?.startsWith('pinned-java-'),
    )
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([, entry]) => entry);
  return {
    hash: createHash('sha256').update(historical.join('\n')).digest('hex'),
    added: Object.values(entries).filter(
      ({ source }) => source === 'pinned-java-48fcb2f6',
    ).length,
  };
}

const text = readFileSync(CACHE, 'utf8');

it('keeps the historical entries and tags the added ones', () => {
  expect(readCache(text)).toStrictEqual({ hash: HISTORICAL, added: 82 });
});

it('notices one changed digit in a historical entry', () => {
  const changed = text.replace(/("megamekBV": \d*)\d/, (_match, head: string) =>
    head.endsWith('0') ? `${head}1` : `${head}0`,
  );
  expect(changed).not.toBe(text);
  expect(readCache(changed).hash).not.toBe(HISTORICAL);
});
