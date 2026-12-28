/**
 * Checks that a build or an installer is complete.
 *
 *   node scripts/ci/package-contents.mjs web         the built web app and desktop code
 *   node scripts/ci/package-contents.mjs installers  every file in desktop/release-upload
 *
 * Every required file of public/ must be inside with the same bytes, no link may lead
 * out of the package, and a Linux archive must hold exactly the unpacked app.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import tar from 'tar-stream';

import {
  imageSourceFiles,
  isDesktopPublicFile,
} from '../next/deployment-files.mjs';

const ROOTS = [
  '.next/standalone',
  '.next/static',
  'desktop/dist',
  'public/record-sheets',
];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const digest = (file) => sha256(fs.readFileSync(file));
const posix = (from, to) => path.relative(from, to).split(path.sep).join('/');
const isFile = (file) =>
  fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/** True when child is parent or lies under it (both already resolved). */
function within(parent, child) {
  const relative = path.relative(parent, child);
  return !(path.isAbsolute(relative) || relative.split(path.sep)[0] === '..');
}

/**
 * Absolute path with every symlink on the way followed, including `..` after a
 * link; parts that do not exist are kept as written. Throws on a link loop.
 */
function resolvePath(file) {
  const separator = process.platform === 'win32' ? /[\\/]+/ : /\/+/;
  const absolute = path.isAbsolute(file)
    ? file
    : `${process.cwd()}${path.sep}${file}`;
  let current = path.parse(absolute).root;
  const parts = absolute.slice(current.length).split(separator);
  let hops = 0;
  while (parts.length) {
    const part = parts.shift();
    if (!part || part === '.') continue;
    if (part === '..') {
      current = path.dirname(current);
      continue;
    }
    const next = path.join(current, part);
    let linked = false;
    try {
      linked = fs.lstatSync(next).isSymbolicLink();
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
    if (!linked) {
      current = next;
      continue;
    }
    if ((hops += 1) > 40) throw new Error(`Symlink loop at ${next}`);
    let target = fs.readlinkSync(next);
    if (path.isAbsolute(target)) {
      current = path.parse(target).root;
      target = target.slice(current.length);
    }
    parts.unshift(...target.split(separator));
  }
  return current;
}

/** The link's target text; throws when it leads out of the package. */
function linkTarget(item, packageRoot) {
  const target = fs.readlinkSync(item);
  const candidate = path.isAbsolute(target)
    ? target
    : `${path.dirname(item)}${path.sep}${target}`;
  const boundary = resolvePath(packageRoot);
  const resolved = resolvePath(candidate);
  if (!within(boundary, resolved))
    throw new Error(
      `Link leads out of the package: ${item} -> ${target} (${resolved}, package ${boundary})`,
    );
  return target;
}

/** Every entry under directory; directory links are listed, never entered. */
function* walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const item = path.join(directory, entry.name);
    yield [item, entry];
    if (entry.isDirectory()) yield* walk(item);
  }
}

/** Every public file must be in the package with the same bytes. */
function verifyPublic(source, packaged, desktop = false) {
  let count = 0;
  for (const [original, entry] of fs.existsSync(source) ? walk(source) : []) {
    if (entry.isSymbolicLink())
      throw new Error(`Linked public input: ${original}`);
    if (!entry.isFile()) continue;
    if (desktop && !isDesktopPublicFile(path.relative(source, original)))
      continue;
    const target = path.join(packaged, path.relative(source, original));
    if (!isFile(target) || digest(original) !== digest(target))
      throw new Error(`Packaged public byte mismatch: ${original}`);
    count += 1;
  }
  if (!count) throw new Error('Public inventory missing');
}

/**
 * The image holds no source except what server.js requires. A build that traces
 * another file here has code that reads it at run time.
 */
function verifySources(image) {
  const found = ['src', 'packages'].flatMap((name) => {
    const directory = path.join(image, name);
    return fs.existsSync(directory)
      ? [...walk(directory)]
          .filter(([, entry]) => !entry.isDirectory())
          .map(([item]) => posix(image, item))
      : [];
  });
  const extra = found.filter((file) => !imageSourceFiles.includes(file));
  if (extra.length)
    throw new Error(
      `Unlisted source files in the build: ${extra.join(', ')}. If the app reads one at run time, add it to imageSourceFiles in scripts/next/deployment-files.mjs`,
    );
  const missing = imageSourceFiles.filter((file) => !found.includes(file));
  if (missing.length)
    throw new Error(`Missing from the build: ${missing.join(', ')}`);
}

/** Throws unless the web build under root is complete. */
export function checkWeb(root) {
  for (const name of ROOTS) {
    const directory = path.join(root, name);
    if (!fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory())
      throw new Error(`Missing build folder: ${name}`);
    let files = 0;
    for (const [item, entry] of walk(directory)) {
      if (entry.isDirectory()) continue;
      if (entry.isSymbolicLink()) linkTarget(item, directory);
      else if (!entry.isFile())
        throw new Error(`Unknown file type in the build: ${item}`);
      files += 1;
    }
    if (!files) throw new Error(`Empty build folder: ${name}`);
  }
  for (const file of [
    '.next/standalone/server.js',
    '.next/standalone/.next/BUILD_ID',
    'desktop/dist/electron/main.js',
  ])
    if (!isFile(path.join(root, file)))
      throw new Error(`Missing from the build: ${file}`);
  verifySources(path.join(root, '.next/standalone'));
  verifyPublic(
    path.join(root, 'public'),
    path.join(root, '.next/standalone/public'),
  );
}

/** Headers of a .tar.gz, each with the sha256 of its content. */
async function tarMembers(archive) {
  const members = [];
  const extract = tar.extract();
  extract.on('entry', (header, stream, next) => {
    const hash = createHash('sha256');
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => {
      members.push({ ...header, sha256: hash.digest('hex') });
      next();
    });
  });
  await pipeline(fs.createReadStream(archive), createGunzip(), extract);
  return members;
}

/**
 * Require the .tar.gz to hold exactly the files and links of the unpacked
 * application, with the same bytes, and the unpacked public copy to match.
 */
export async function verifyInstaller(archive, unpackedInput, publicInput) {
  const unpacked = resolvePath(unpackedInput);
  if (!fs.statSync(unpacked, { throwIfNoEntry: false })?.isDirectory())
    throw new Error('Unpacked application missing');
  const expected = new Map();
  for (const [item, entry] of walk(unpacked)) {
    const name = posix(unpacked, item);
    const prefix = 'resources/next-standalone/public/';
    if (
      name.startsWith(prefix) &&
      !entry.isDirectory() &&
      !isDesktopPublicFile(name.slice(prefix.length))
    )
      throw new Error(`Unexpected desktop model: ${name}`);
    if (entry.isSymbolicLink()) {
      expected.set(name, `link ${linkTarget(item, unpacked)}`);
    } else if (entry.isFile()) expected.set(name, `file ${digest(item)}`);
    else if (!entry.isDirectory())
      throw new Error(`Unknown unpacked member type: ${item}`);
  }
  if (!expected.size) throw new Error('Unpacked inventory missing');
  const members = await tarMembers(archive);
  const anchor = 'resources/next-standalone/server.js';
  const roots = members
    .filter(({ name }) => name === anchor || name.endsWith(`/${anchor}`))
    .map(({ name }) => name.slice(0, -anchor.length));
  if (roots.length !== 1)
    throw new Error('Installer runtime root missing/ambiguous');
  const [prefix] = roots;
  const actual = new Map();
  const hashes = new Map();
  for (const member of members) {
    if (member.type === 'directory') continue;
    if (!member.name.startsWith(prefix))
      throw new Error('Installer member outside application root');
    const name = member.name.slice(prefix.length);
    if (
      name.startsWith('/') ||
      name.split('/').includes('..') ||
      actual.has(name)
    )
      throw new Error('Unsafe/duplicate installer member');
    if (member.type === 'symlink') actual.set(name, `link ${member.linkname}`);
    else if (['file', 'contiguous-file', 'link'].includes(member.type)) {
      // A hard link carries no bytes: it takes those of the earlier member.
      const hash =
        member.type === 'link' ? hashes.get(member.linkname) : member.sha256;
      if (!hash) throw new Error('Installer member unreadable');
      hashes.set(member.name, hash);
      actual.set(name, `file ${hash}`);
    } else throw new Error('Unknown installer member type');
  }
  if (
    actual.size !== expected.size ||
    [...expected].some(([name, value]) => actual.get(name) !== value)
  )
    throw new Error(
      'Installer inventory/bytes differ from complete unpacked application',
    );
  verifyPublic(
    resolvePath(publicInput),
    path.join(unpacked, 'resources/next-standalone/public'),
    true,
  );
}

/** Throws unless desktop/release-upload holds complete installers. */
export async function checkInstallers(root) {
  const directory = path.join(root, 'desktop/release-upload');
  let installers = 0;
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size <= 0)
      throw new Error(`Invalid installer output: ${name}`);
    if (/\.(yml|blockmap)$/.test(name)) continue;
    if (!/\.(exe|msi|dmg|zip|AppImage|deb|rpm|tar\.gz)$/.test(name))
      throw new Error(`Unknown installer file: ${name}`);
    if (name.endsWith('.tar.gz'))
      await verifyInstaller(
        file,
        path.join(root, 'desktop/release/linux-unpacked'),
        path.join(root, 'public'),
      );
    installers += 1;
  }
  if (!installers) throw new Error('No installer was built');
}

const CHECKS = { web: checkWeb, installers: checkInstallers };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [kind, ...rest] = process.argv.slice(2);
    if (!Object.hasOwn(CHECKS, kind) || rest.length)
      throw new Error('Usage: package-contents.mjs web|installers');
    await CHECKS[kind](process.cwd());
    console.log(`Complete: ${kind}`);
  } catch (error) {
    console.error(`Package check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
