/**
 * Byte censuses behind budget-artifacts.mjs.
 *
 * measureWeb: complete web-build artifact census and ZIP, including hidden Next
 * output. The four roots are exactly the web-build upload/download contract.
 * The static copy inside standalone and the separate static tree are both
 * intentional bytes. No directory/file filtering, deduplication, or size
 * supplied by a caller.
 *
 * verifyInstaller: a complete Linux tar installer against its real unpacked
 * application.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import tar from 'tar-stream';

import { readZip, writeZip } from './zip.mjs';

const ROOTS = [
  '.next/standalone',
  '.next/static',
  'desktop/dist',
  'public/record-sheets',
];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const digest = (file) => sha256(fs.readFileSync(file));
/** Order strings by their UTF-8 bytes (code point order). */
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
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
export function resolvePath(file) {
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

/** Read link metadata; resolve only to enforce the artifact boundary. */
function linkMetadata(item, artifactRoot) {
  const target = fs.readlinkSync(item);
  const candidate = path.isAbsolute(target)
    ? target
    : `${path.dirname(item)}${path.sep}${target}`;
  const boundary = resolvePath(artifactRoot);
  let resolved;
  try {
    resolved = resolvePath(candidate);
  } catch (error) {
    throw new Error(
      `Unresolvable artifact link: ${item}; target='${target}'; artifactRoot=${boundary}: ${error.message}`,
    );
  }
  if (!within(boundary, resolved))
    throw new Error(
      `Escaping artifact link: ${item}; target='${target}'; resolved=${resolved}; artifactRoot=${boundary}`,
    );
  return {
    target,
    targetStatus: fs.existsSync(resolved) ? 'present' : 'dangling-in-root',
  };
}

function summarizeLinks(entries) {
  const links = entries.filter((entry) => entry.kind === 'symlink');
  const paths = (list) => list.map((entry) => entry.path).sort(byBytes);
  const dangling = links.filter(
    (entry) => entry.targetStatus === 'dangling-in-root',
  );
  // Reaching a complete census means every link passed the escape boundary.
  return {
    count: links.length,
    paths: paths(links),
    danglingCount: dangling.length,
    danglingPaths: paths(dangling),
    escapingCount: 0,
  };
}

/** Every entry under directory; directory links are listed, never entered. */
function* walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const item = path.join(directory, entry.name);
    yield [item, entry];
    if (entry.isDirectory()) yield* walk(item);
  }
}

/** Packaged public byte identity shared by web and installer measurements. */
function verifyPublic(source, packaged) {
  let count = 0;
  for (const [original, entry] of fs.existsSync(source) ? walk(source) : []) {
    if (entry.isSymbolicLink())
      throw new Error(`Linked public input: ${original}`);
    if (!entry.isFile()) continue;
    const target = path.join(packaged, path.relative(source, original));
    if (!isFile(target) || digest(original) !== digest(target))
      throw new Error(`Packaged public byte mismatch: ${original}`);
    count += 1;
  }
  if (!count) throw new Error('Public inventory missing');
  return count;
}

function census(root) {
  const files = [];
  for (const name of ROOTS) {
    const directory = path.join(root, name);
    if (!fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory())
      throw new Error(`Missing/linked artifact root: ${name}`);
    const start = files.length;
    // Never recurse into directory links or read a file link's referent.
    for (const [item, entry] of walk(directory)) {
      if (entry.isSymbolicLink()) {
        const metadata = linkMetadata(item, directory);
        const content = Buffer.from(metadata.target);
        files.push({
          path: posix(root, item),
          kind: 'symlink',
          ...metadata,
          bytes: content.length,
          sha256: sha256(content),
        });
      } else if (entry.isFile()) {
        files.push({
          path: posix(root, item),
          bytes: fs.statSync(item).size,
          sha256: digest(item),
        });
      } else if (!entry.isDirectory())
        throw new Error(`Unknown artifact member type: ${item}`);
    }
    if (files.length === start) throw new Error(`Empty artifact root: ${name}`);
  }
  for (const sentinel of [
    '.next/standalone/server.js',
    '.next/standalone/.next/BUILD_ID',
    'desktop/dist/electron/main.js',
  ])
    if (!isFile(path.join(root, sentinel)))
      throw new Error(`Missing packaged runtime: ${sentinel}`);
  // Every public file must survive hydration with the same bytes. Incomplete
  // old artifacts that dropped hidden .next output or public assets fail.
  verifyPublic(
    path.join(root, 'public'),
    path.join(root, '.next/standalone/public'),
  );
  return files.sort((a, b) => byBytes(a.path, b.path));
}

/**
 * Census the web build under rootInput, ZIP it to archiveInput (unless
 * verifyExisting) and check every ZIP member against the census.
 */
export function measureWeb(
  rootInput,
  archiveInput,
  { verifyExisting = false } = {},
) {
  const root = resolvePath(rootInput);
  const archive = resolvePath(archiveInput);
  const files = census(root);
  if (
    ['.next', 'desktop/dist', 'public'].some((input) =>
      within(path.join(root, input), archive),
    )
  )
    throw new Error('Archive must be outside artifact inputs');
  if (!verifyExisting) {
    fs.mkdirSync(path.dirname(archive), { recursive: true });
    writeZip(
      archive,
      (function* members() {
        for (const entry of files) {
          const file = path.join(root, entry.path);
          const linked = entry.kind === 'symlink';
          const stat = fs.lstatSync(file);
          yield {
            name: entry.path,
            data: linked ? Buffer.from(entry.target) : fs.readFileSync(file),
            mode: linked ? fs.constants.S_IFLNK | 0o777 : stat.mode,
            mtime: stat.mtime,
          };
        }
      })(),
    );
  }
  const bytes = fs.readFileSync(archive);
  const zipped = readZip(bytes);
  const members = new Map(zipped.map((member) => [member.name, member]));
  if (
    zipped.length !== files.length ||
    members.size !== files.length ||
    !files.every((entry) => members.has(entry.path))
  )
    throw new Error('ZIP inventory differs from complete artifact');
  for (const entry of files) {
    const member = members.get(entry.path);
    const linked = (member.mode & fs.constants.S_IFMT) === fs.constants.S_IFLNK;
    if (linked !== (entry.kind === 'symlink'))
      throw new Error(`ZIP link type mismatch: ${entry.path}`);
    const content = member.read();
    if (content.length !== entry.bytes || sha256(content) !== entry.sha256)
      throw new Error(`ZIP byte mismatch: ${entry.path}`);
  }
  return {
    unit: 'bytes',
    roots: ROOTS,
    standaloneStaticBytes: files
      .filter((entry) => /^\.next\/(standalone|static)\//.test(entry.path))
      .reduce((sum, entry) => sum + entry.bytes, 0),
    webZipBytes: bytes.length,
    files,
    symlinks: {
      ...summarizeLinks(files),
      byteAccounting: 'encoded target path bytes; referents are not followed',
    },
    archive: { path: archive, sha256: sha256(bytes) },
  };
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
  const links = [];
  for (const [item, entry] of walk(unpacked)) {
    const name = posix(unpacked, item);
    if (entry.isSymbolicLink()) {
      const metadata = linkMetadata(item, unpacked);
      expected.set(name, `link ${metadata.target}`);
      links.push({ kind: 'symlink', path: name, ...metadata });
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
  const publicFiles = verifyPublic(
    resolvePath(publicInput),
    path.join(unpacked, 'resources/next-standalone/public'),
  );
  return {
    complete: true,
    members: actual.size,
    publicFiles,
    symlinks: summarizeLinks(links),
  };
}
