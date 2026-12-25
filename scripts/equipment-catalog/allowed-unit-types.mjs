// Byte-preserving edits that add a metadata field to a catalog file and to its
// frozen row in baseline.json, used by technology-advancement.mjs.
//
// allowed-unit-types-source.json, beside this file, records which catalog
// records carry which `allowedUnitTypes`, with the Java lines that set those
// flags, and under `withoutList` why the others carry none.
// allowed-unit-types.test.mjs holds the catalog, the baseline and the loader to
// it.
import assert from 'node:assert/strict';

/** Shared byte-preserving insertion for additive catalog metadata. */
export function appendCatalogField(text, id, field, value) {
  const marker = `\n      "id": ${JSON.stringify(id)},`;
  const start = text.indexOf(marker);
  assert(
    start >= 0 && text.indexOf(marker, start + 1) < 0,
    `Ambiguous item: ${id}`,
  );
  const end = text.indexOf('\n    }', start);
  assert(end >= 0, `Missing item end: ${id}`);
  return `${text.slice(0, end)},\n      ${JSON.stringify(field)}: ${JSON.stringify(value)}${text.slice(end)}`;
}

export function updateBaselineText(
  text,
  before,
  after,
  value,
  field = 'allowedUnitTypes',
) {
  const marker = `\n    "file": ${JSON.stringify(before.file)},\n    "index": ${before.index},\n    "id": ${JSON.stringify(before.id)},`;
  const start = text.indexOf(marker);
  assert(start >= 0, `Missing baseline row: ${before.file}:${before.id}`);
  const end = text.indexOf('\n  }', start);
  assert(end >= 0, `Missing baseline row end: ${before.id}`);
  const block = appendCatalogField(
    text.slice(start, end),
    before.id,
    field,
    value,
  );
  const oldHash = `"sha256": "${before.sha256}"`;
  assert(block.includes(oldHash), `Missing baseline hash: ${before.id}`);
  return (
    text.slice(0, start) +
    block.replace(oldHash, `"sha256": "${after.sha256}"`) +
    text.slice(end)
  );
}
