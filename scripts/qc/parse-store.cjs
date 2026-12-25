'use strict';
/**
 * Results of parsing single files, kept between runs of the static gates and
 * shared by every worktree of this user. A gate still lists, reads and judges
 * every file on every run; only the parse of unchanged text is reused.
 *
 * An entry's key is the hash of the file's text and of the part of its name
 * that `compute` may see (`nameSuffix`), so a result can never depend on where
 * the file is. One pack file holds the entries of one version of the parsing
 * code: its name is the hash of that code (`sources`) and of the installed
 * TypeScript, so changing either starts a new pack.
 *
 * The pack starts with the hash of the rest. A pack that is missing, cut short
 * or altered is treated as empty, and its files are parsed again. A writer
 * merges the pack on disk with its own entries and renames a finished temporary
 * file over it: a reader sees a whole pack, and two writers at the same moment
 * lose at most some reuse. A store that cannot be written is only slower.
 *
 * MEKSTATION_PARSE_STORE names another folder (the tests use their own). This is
 * a CommonJS file because ES modules, tsx and Jest all load it.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Entries a pack keeps; the tree has about 12,000 code files. */
const MAX_ENTRIES = 30_000;
/** Packs of one store that are kept, newest first: one per code version. */
const MAX_PACKS = 4;
const ABANDONED_MS = 60 * 60 * 1000;

const hash = (data, encoding = 'hex') => crypto.hash('sha256', data, encoding);

/** The folder that holds the packs. */
function storeFolder() {
  return (
    process.env.MEKSTATION_PARSE_STORE ||
    path.join(
      process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'),
      'mekstation-parse-store',
    )
  );
}

/** The name from its first dot: all that a parse may know about the path. */
function nameSuffix(relFile) {
  const name = path.posix.basename(relFile);
  const dot = name.indexOf('.');
  return dot < 0 ? '' : name.slice(dot);
}

/** The pack's entries as key -> JSON text; empty when it is missing or damaged. */
function readPack(file) {
  const entries = new Map();
  let data;
  try {
    data = fs.readFileSync(file);
  } catch {
    return entries;
  }
  const end = data.indexOf('\n');
  const body = data.subarray(end + 1);
  if (end < 0 || data.toString('latin1', 0, end) !== hash(body)) return entries;
  for (const line of body.toString('utf8').split('\n')) {
    const tab = line.indexOf('\t');
    if (tab > 0) entries.set(line.slice(0, tab), line.slice(tab + 1));
  }
  return entries;
}

/** Deletes this store's older packs and temporary files a killed run left. */
function removeOld(folder, name) {
  const packs = [];
  for (const entry of fs.readdirSync(folder)) {
    if (!entry.startsWith(`${name}-`)) continue;
    const file = path.join(folder, entry);
    const { mtimeMs } = fs.statSync(file);
    if (entry.endsWith('.pack')) packs.push({ file, mtimeMs });
    else if (entry.endsWith('.tmp') && Date.now() - mtimeMs > ABANDONED_MS)
      fs.rmSync(file, { force: true });
  }
  packs.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const { file } of packs.slice(MAX_PACKS)) fs.rmSync(file);
}

/**
 * Opens the store `name`. `sources` are the files whose code decides what
 * `compute` returns.
 *
 * @param {string} name
 * @param {string[]} sources absolute paths
 * @param {{ maxEntries?: number }} [options]
 */
function openParseStore(name, sources, { maxEntries = MAX_ENTRIES } = {}) {
  const typescript = require.resolve('typescript/package.json');
  const version = hash(
    [typescript, ...sources]
      .map((file) => hash(fs.readFileSync(file)))
      .join('\n'),
  );
  const folder = storeFolder();
  const pack = path.join(folder, `${name}-${version.slice(0, 32)}.pack`);
  const stored = readPack(pack);
  const used = new Map();
  let parsed = 0;

  return {
    /** The stored result for this text, or `compute(suffix, text)`. */
    get(relFile, text, compute) {
      const suffix = nameSuffix(relFile);
      const key = hash(`${suffix}\0${text}`, 'base64url');
      const known = used.get(key) ?? stored.get(key);
      if (known !== undefined) {
        used.set(key, known);
        return JSON.parse(known);
      }
      parsed += 1;
      const result = compute(suffix, text);
      used.set(key, JSON.stringify(result));
      return result;
    },

    /** Adds this run's new results to the pack; does nothing without any. */
    save() {
      if (parsed === 0) return;
      const temporary = `${pack}.${process.pid}.${crypto.randomUUID()}.tmp`;
      try {
        fs.mkdirSync(folder, { recursive: true });
        // Entries this run used go last; the oldest unused ones drop out first.
        const entries = readPack(pack);
        for (const [key, value] of used) {
          entries.delete(key);
          entries.set(key, value);
        }
        const body = [...entries]
          .slice(-maxEntries)
          .map(([key, value]) => `${key}\t${value}\n`)
          .join('');
        fs.writeFileSync(temporary, `${hash(body)}\n${body}`);
        fs.renameSync(temporary, pack);
        parsed = 0;
        removeOld(folder, name);
      } catch {
        // Another process may have removed a file first, or the disk is full or
        // read-only. The findings do not depend on the store.
        try {
          fs.rmSync(temporary, { force: true });
        } catch {
          // There is no folder, so there is no file to remove.
        }
      }
    },
  };
}

module.exports = { nameSuffix, openParseStore };
