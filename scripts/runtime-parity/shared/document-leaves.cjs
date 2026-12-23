'use strict';
// The one owner of canonical JSON text and of leaf-path document comparison: rows.mjs re-exports canonicalJson,
// vehicle-document.mjs and lens-laws.cjs compare documents through documentLeaves/leafDiff. A CommonJS file only so
// that both Node and the Jest capture (which cannot load an .mjs) can load it unchanged; it requires nothing.

/** Sorted keys, undefined dropped, non-finite numbers rejected. Matches the scratch harnesses' canonical(). */
function canonicalJson(value) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .filter((k) => v[k] !== undefined)
          .map((k) => [k, walk(v[k])]),
      );
    if (typeof v === 'number' && !Number.isFinite(v))
      throw new Error('Non-finite number in row');
    return v;
  };
  return JSON.stringify(walk(value));
}

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** True when `path` is one of the `{key}` entries or lies under one. */
function isUnderKey(path, keys) {
  return keys.some(
    ({ key }) =>
      path === key || path.startsWith(`${key}.`) || path === `${key}[]`,
  );
}

/**
 * Every leaf of a document as path -> canonical value text. Objects are walked (`armor.barRating`); an array is one
 * leaf compared whole (`quirks[]`); an empty object is a leaf (`{}`). Top-level keys in `skip` are left out.
 */
function documentLeaves(document, skip = []) {
  const leaves = new Map();
  const walk = (value, path) => {
    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (!keys.length) leaves.set(path, '{}');
      for (const key of keys) {
        if (!path && skip.includes(key)) continue;
        walk(value[key], path ? `${path}.${key}` : key);
      }
    } else if (Array.isArray(value))
      leaves.set(`${path}[]`, canonicalJson(value));
    else leaves.set(path, canonicalJson(value));
  };
  walk(document, '');
  return leaves;
}

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * Leaf paths of `before` that `after` lost (`lost`) or holds with another value (`changed`), sorted by path. With
 * `added`, also the paths only `after` has (`added`). Paths under an `exempt` key and top-level `skip` keys are not
 * compared. No value is normalised: a default written out, or another spelling, is a difference.
 */
function leafDiff(
  before,
  after,
  { skip = [], exempt = [], added = false } = {},
) {
  const a = documentLeaves(before, skip);
  const b = documentLeaves(after, skip);
  const diffs = [];
  for (const [path, value] of a) {
    if (isUnderKey(path, exempt)) continue;
    if (!b.has(path)) diffs.push({ path, change: 'lost' });
    else if (b.get(path) !== value) diffs.push({ path, change: 'changed' });
  }
  if (added)
    for (const path of b.keys())
      if (!a.has(path) && !isUnderKey(path, exempt))
        diffs.push({ path, change: 'added' });
  return diffs.sort(byPath);
}

module.exports = { canonicalJson, documentLeaves, isUnderKey, leafDiff };
