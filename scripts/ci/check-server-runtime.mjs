// Fails when a shipped standalone image lacks the prebuilt server runtime that
// server.js loads (W1.2-serverruntimeci). Without it the server warns and
// compiles about 1,100 TypeScript modules through tsx at start, which no other
// CI step notices.
//   node scripts/ci/check-server-runtime.mjs --pack <electron-builder output dir> --expect <hydrated standalone dir>
//   node scripts/ci/check-server-runtime.mjs --image <standalone image dir> [--expect <hydrated standalone dir>]
// --pack checks every packed app under the output dir (<platform>-unpacked and
// mac*/<name>.app); --expect also requires each bundle to match the hydrated
// copy byte for byte. Exit 0 when every bundle is present, non-empty and
// matching; 1 otherwise, listing each problem.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} from '../../packages/server/src/lib/server/serverRuntimeBundles.js';

const PACKED_IMAGE_DIR = 'next-standalone';

function isDirectory(directory) {
  return fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory();
}

/** The packed standalone images electron-builder wrote under its output dir. */
export function findPackedImages(releaseDir) {
  if (!isDirectory(releaseDir)) return [];
  const images = [];
  for (const entry of fs.readdirSync(releaseDir).sort()) {
    const outDir = path.join(releaseDir, entry);
    if (entry.endsWith('-unpacked'))
      images.push(path.join(outDir, 'resources', PACKED_IMAGE_DIR));
    else if (entry.startsWith('mac') && isDirectory(outDir))
      for (const app of fs.readdirSync(outDir).sort())
        if (app.endsWith('.app'))
          images.push(
            path.join(outDir, app, 'Contents', 'Resources', PACKED_IMAGE_DIR),
          );
  }
  return images;
}

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Every problem with the server runtime of each image; empty when all pass. */
export function checkServerRuntime(images, expectDir = null) {
  const problems = [];
  for (const image of images) {
    for (const { output } of Object.values(SERVER_RUNTIME_BUNDLES)) {
      const relative = path.join(SERVER_RUNTIME_BUNDLE_DIR, output);
      const file = path.join(image, relative);
      const size = fs.statSync(file, { throwIfNoEntry: false })?.size;
      if (size === undefined) {
        problems.push(`missing ${file}`);
        continue;
      }
      if (size === 0) {
        problems.push(`empty ${file}`);
        continue;
      }
      if (!expectDir) continue;
      const expected = path.join(expectDir, relative);
      if (!fs.existsSync(expected)) {
        problems.push(`hydrated copy missing ${expected}`);
        continue;
      }
      if (sha256(file) !== sha256(expected))
        problems.push(`${file} differs from the hydrated copy ${expected}`);
    }
  }
  return problems;
}

// A flag given without a value yields undefined, so it is refused rather than read as absent.
function argValue(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) return null;
  const value = argv[index + 1];
  return value && !value.startsWith('--') ? value : undefined;
}

export function main(argv) {
  const pack = argValue(argv, '--pack');
  const image = argValue(argv, '--image');
  const expectDir = argValue(argv, '--expect');
  if (
    !pack === !image ||
    [pack, image, expectDir].some((value) => value === undefined)
  ) {
    console.error(
      'usage: check-server-runtime.mjs (--pack <dir> | --image <dir>) [--expect <dir>]',
    );
    return 1;
  }
  const images = pack ? findPackedImages(pack) : [image];
  if (images.length === 0) {
    console.error(
      `server-runtime check failed: no packed app with resources/${PACKED_IMAGE_DIR} under ${pack}`,
    );
    return 1;
  }
  const problems = checkServerRuntime(images, expectDir);
  if (problems.length > 0) {
    console.error(
      `server-runtime check failed: server.js loads these prebuilt bundles and, without them, compiles its TypeScript through tsx at start (slow first start).\n${problems
        .map((problem) => `  - ${problem}`)
        .join('\n')}`,
    );
    return 1;
  }
  const bundles = Object.values(SERVER_RUNTIME_BUNDLES)
    .map(({ output }) => output)
    .join(', ');
  for (const checked of images)
    console.log(
      `server-runtime OK: ${checked} (${bundles}${expectDir ? `; matches ${expectDir}` : ''})`,
    );
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
