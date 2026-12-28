'use strict';
/**
 * The files that a file imports, read from its text. A CommonJS file, because
 * Jest cannot load an ES module from the TypeScript that also uses it.
 */
const fs = require('node:fs');
const path = require('node:path');

const { aliasPaths } = require('../lib/package-roots.cjs');

const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
  '/index.mjs',
];

const IMPORT_RE =
  /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|jest\.(?:mock|requireActual)\(\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm;

function toRel(root, abs) {
  return path.relative(root, abs).split(path.sep).join('/');
}

/** Every file an import base could name, in resolution order. */
function importCandidates(base) {
  // The last two: a '.js' specifier that names a TypeScript source.
  const stripped = base.replace(/\.(c|m)?js$/, '');
  return [
    ...RESOLVE_SUFFIXES.map((suffix) => base + suffix),
    ...(stripped === base ? [] : [stripped + '.ts', stripped + '.tsx']),
  ];
}

function resolveBase(root, base) {
  return (
    importCandidates(base).find(
      (candidate) =>
        fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
    ) ?? null
  );
}

/** The bases a local specifier can name, in resolution order. */
function importBases(fromFile, root, specifier) {
  if (specifier.startsWith('@/')) {
    return aliasPaths(specifier).map((file) => path.join(root, file));
  }
  if (specifier.startsWith('.')) {
    return [path.resolve(path.dirname(fromFile), specifier)];
  }
  return []; // a package: covered by the package-lock.json global rule
}

/**
 * Repo-relative paths of every local file the entries import, transitively.
 * A local import that resolves to nothing (its file deleted in this change)
 * contributes every path it could have named, so the deletion still counts.
 */
function importClosure(root, entries) {
  const seen = new Set();
  const missing = new Set();
  // Many files import the same ones, and every lookup asks the disk.
  const lookups = new Map();
  const lookUp = (base) => {
    if (!lookups.has(base)) lookups.set(base, resolveBase(root, base));
    return lookups.get(base);
  };
  const stack = entries.map((entry) => path.resolve(root, entry));
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|tsx|js|jsx|mjs|cjs|mdx)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(IMPORT_RE)) {
      const specifier = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5];
      const bases = importBases(file, root, specifier);
      let resolved = null;
      for (const base of bases) resolved ??= lookUp(base);
      if (resolved) {
        if (!seen.has(resolved)) stack.push(resolved);
        continue;
      }
      for (const candidate of bases.flatMap(importCandidates))
        missing.add(candidate);
    }
  }
  return new Set([...seen, ...missing].map((file) => toRel(root, file)));
}

module.exports = { importClosure, resolveBase, toRel };
