'use strict';
/**
 * The folders that hold product source, for every script and config that has to
 * find, walk or match it. The list itself lives in tsconfig.json: it is what
 * the "at" alias resolves to, in order, and the first entry is the home every
 * other root shadows. A CommonJS file, because Jest configs, ES modules and
 * TypeScript all load it.
 *
 * Rules and globs keep naming a folder by its path in the first root. srcPath
 * maps a file of any root to that name before it is compared, so a rule holds
 * wherever its files live; inEveryRoot turns such a name into real paths.
 *
 * Quote no folder name here: the test cache (scripts/jest/cached-tests.js)
 * would take it for data that every importer of this file reads.
 */
const fs = require('node:fs');
const path = require('node:path');

const { compilerOptions } = require('../../tsconfig.json');

/** Every root, in the order the alias tries them. */
const SOURCE_ROOTS = compilerOptions.paths['@/*'].map((entry) =>
  path.posix.normalize(entry.replace(/\/\*$/, '')),
);
const [HOME] = SOURCE_ROOTS;

/** Regular expression source that matches any one root. */
const SOURCE_ROOT_PATTERN = `(?:${SOURCE_ROOTS.join('|')})`;

const isUnder = (file, root) => file === root || file.startsWith(`${root}/`);

/** The paths an alias specifier can name, in resolution order. */
function aliasPaths(specifier) {
  return SOURCE_ROOTS.map((root) => `${root}/${specifier.slice('@/'.length)}`);
}

/** `file` named as if it were in the first root; a path outside them is kept. */
function srcPath(file) {
  const root = SOURCE_ROOTS.find((entry) => isUnder(file, entry));
  return root ? `${HOME}${file.slice(root.length)}` : file;
}

/**
 * Whether `file` is under `folder` (a plain prefix), whichever root each names:
 * the file may have moved, and so may the folder a rule spells out.
 */
function isIn(file, folder) {
  return srcPath(file).startsWith(srcPath(folder));
}

/** A source path or glob in every root; anything else as it is. */
function inEveryRoot(file) {
  const named = srcPath(file);
  return isUnder(named, HOME)
    ? SOURCE_ROOTS.map((root) => `${root}${named.slice(HOME.length)}`)
    : [file];
}

/** The places a source file or folder exists in `repoRoot`, one per root. */
function locateAll(repoRoot, file) {
  return inEveryRoot(file).filter((entry) =>
    fs.existsSync(path.join(repoRoot, entry)),
  );
}

/** Where a source file is in `repoRoot`; its given path when no root has it. */
function locate(repoRoot, file) {
  return locateAll(repoRoot, file)[0] ?? file;
}

module.exports = {
  SOURCE_ROOTS,
  SOURCE_ROOT_PATTERN,
  aliasPaths,
  inEveryRoot,
  isIn,
  locate,
  locateAll,
  srcPath,
};
