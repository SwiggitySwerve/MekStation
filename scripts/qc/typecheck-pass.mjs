// Remembers the last tree that passed `npm run typecheck`, so the commit hook
// does not check exactly the same tree again. Only a pass is ever written.
//
// The key covers every file the checker can read or find by name:
// - outside node_modules, the content of each code and JSON file, ignored ones
//   included, because tsconfig globs do not read .gitignore. This holds the
//   tsconfigs, package.json, the lock file and the generated .next types;
// - inside node_modules, the size and change times of declarations, JSON and
//   the compiler. Plain JavaScript there is keyed by name: it is never read;
// - TSRS_* variables, the platform and node_modules folders above the root.
// Other dot folders are left out because TypeScript globs skip them. If the
// checker reads such a file after all, `covers` says no and no pass is written.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const CACHE = 'node_modules/.cache/mekstation';
const RECORD = `${CACHE}/typecheck-pass`;
const LISTINGS = `${CACHE}/typecheck-folders.json`;
/** A folder changed this shortly before it was listed may change again unseen. */
const SETTLED_MS = 1000;
const INPUT = /\.(?:[cm]?[jt]s|[jt]sx|json)$/;
const JAVASCRIPT = /\.(?:[cm]?js|jsx)$/;
const COMPILER_FILES = /^node_modules\/@?tsrs\//;
const GENERATED_TYPES = ['.next/types', '.next/dev/types'];

const run = promisify(execFile);

/**
 * Folder contents, kept between runs. Listing 4,500 folders waits up to ten
 * seconds on btrfs while other builds write, but reading their times does not,
 * and a folder's times change whenever a name in it does.
 */
export function openListings(root) {
  let known = {};
  try {
    known = JSON.parse(fs.readFileSync(path.join(root, LISTINGS), 'utf8'));
  } catch {
    // None yet: every folder is listed once.
  }
  let changed = false;
  return {
    /** The names in a folder that matter here, folders ending in a slash. */
    list(folder) {
      const { ino, mtimeMs, ctimeMs } = fs.statSync(path.join(root, folder));
      const stamp = `${ino} ${mtimeMs} ${ctimeMs}`;
      if (known[folder]?.stamp === stamp) return known[folder].names;
      const settled = Date.now() - Math.max(mtimeMs, ctimeMs) > SETTLED_MS;
      const names = [];
      for (const entry of fs.readdirSync(path.join(root, folder), {
        withFileTypes: true,
      })) {
        const file = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.')) names.push(`${entry.name}/`);
        } else if (entry.isSymbolicLink()) {
          throw new Error(`cannot key what the link ${file} leads to`);
        } else if (INPUT.test(file) || COMPILER_FILES.test(file)) {
          names.push(entry.name);
        }
      }
      if (settled) known[folder] = { stamp, names };
      else delete known[folder];
      changed = true;
      return names;
    },
    save() {
      if (!changed) return;
      try {
        fs.mkdirSync(path.join(root, CACHE), { recursive: true });
        fs.writeFileSync(path.join(root, LISTINGS), JSON.stringify(known));
      } catch {
        // The next run lists the folders again.
      }
    },
  };
}

/** Splits the files below `root` into the project's own and installed ones. */
function walk(root, listings) {
  const own = [];
  const installed = [];
  const visit = (folder, inPackages) => {
    for (const name of listings.list(folder)) {
      const file = folder ? `${folder}/${name}` : name;
      if (name.endsWith('/'))
        visit(file.slice(0, -1), inPackages || name === 'node_modules/');
      else (inPackages ? installed : own).push(file);
    }
  };
  visit('', false);
  for (const folder of GENERATED_TYPES)
    if (fs.existsSync(path.join(root, folder))) visit(folder, false);
  return { own, installed };
}

/** The blob ids of the tracked files whose working copy git knows is unchanged. */
async function unchangedBlobs(root) {
  const git = async (...args) =>
    (
      await run('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 })
    ).stdout.split('\0');
  const [tracked, changed] = await Promise.all([
    git('ls-files', '-s', '-v', '-z'),
    git('diff-files', '--name-only', '-z'),
  ]);
  const blobs = new Map();
  for (const line of tracked) {
    // Only `H` at stage 0: git does not look at the working copy of
    // assume-unchanged and skip-worktree files, and a conflict has no one blob.
    const entry = /^H \d+ ([0-9a-f]+) 0\t([\s\S]+)$/.exec(line);
    if (entry) blobs.set(entry[2], entry[1]);
  }
  for (const file of changed) blobs.delete(file);
  return blobs;
}

/** The id git would give this content, so staging a file keeps the key. */
function blobId(file) {
  const content = fs.readFileSync(file);
  return createHash('sha1')
    .update(`blob ${content.length}\0`)
    .update(content)
    .digest('hex');
}

function foldersAbove(root) {
  const parent = path.dirname(root);
  return parent === root ? [] : [parent, ...foldersAbove(parent)];
}

/**
 * The key of everything a typecheck of `root` depends on, and `covers`, which
 * says whether the key holds the content of a file. Null when the tree cannot
 * be keyed, for example without git or with linked packages.
 */
export async function typecheckInputs(root, listings) {
  try {
    const blobsFound = unchangedBlobs(root);
    blobsFound.catch(() => {}); // Reported by the await below, after the walk.
    const { own, installed } = walk(root, listings);
    const blobs = await blobsFound;
    const covered = new Set();
    const lines = [
      root,
      process.platform,
      ...Object.entries(process.env)
        .filter(([name]) => name.startsWith('TSRS_'))
        .map((entry) => entry.join('=')),
      ...foldersAbove(root)
        .map((folder) => path.join(folder, 'node_modules'))
        .filter((folder) => fs.existsSync(folder)),
    ];
    for (const file of own) {
      covered.add(file);
      lines.push(
        `${file}\0${blobs.get(file) ?? blobId(path.join(root, file))}`,
      );
    }
    for (const file of installed) {
      if (JAVASCRIPT.test(file) && !COMPILER_FILES.test(file)) {
        lines.push(file);
        continue;
      }
      covered.add(file);
      const { size, mtimeMs, ctimeMs } = fs.statSync(path.join(root, file));
      lines.push(`${file}\0${size} ${mtimeMs} ${ctimeMs}`);
    }
    return {
      key: createHash('sha256').update(lines.sort().join('\n')).digest('hex'),
      covers: (file) =>
        covered.has(path.relative(root, file).replaceAll('\\', '/')),
    };
  } catch {
    return null;
  }
}

/** Whether the last remembered pass was for this key. */
export function hasPassed(root, key) {
  try {
    return fs.readFileSync(path.join(root, RECORD), 'utf8') === key;
  } catch {
    return false;
  }
}

/** Remembers a pass for `key`, or forgets the last one without a key. */
export function rememberPass(root, key) {
  const file = path.join(root, RECORD);
  try {
    fs.rmSync(file, { force: true });
    if (!key) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, key);
  } catch {
    // Without a record the next commit checks again.
  }
}
