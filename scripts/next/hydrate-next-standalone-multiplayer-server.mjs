#!/usr/bin/env node

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { copyDirectory } from './copy-directory.mjs';
import {
  imageSourceFiles,
  isDeploymentFile,
  pruneDeploymentFiles,
} from './deployment-files.mjs';
import {
  assertNativeBindingsLoad,
  NATIVE_CHECK_SKIP_ENV,
} from './native-bindings.mjs';
import {
  collectRuntimePackages,
  collectTurbopackExternals,
  createPackageSourcePreflight,
  runtimeLoaders,
} from './runtime-packages.mjs';
import { bundleServerRuntime } from './server-runtime-bundle.mjs';
import { storeBattleValues } from './store-battle-values.mjs';

const require = createRequire(import.meta.url);
const {
  SERVER_RUNTIME_BUNDLE_DIR,
} = require('../../packages/server/src/lib/server/serverRuntimeBundles.js');

const root = process.cwd();
const nextDir = path.join(root, '.next');
const standaloneDir = path.join(nextDir, 'standalone');
const generatedServerPath = path.join(standaloneDir, 'server.js');
const standaloneConfigPath = path.join(
  standaloneDir,
  'server.next-config.json',
);
const runtimeModuleDirs = runtimeLoaders;

function rel(filePath) {
  return path.relative(root, filePath);
}

function assertExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing ${label}: ${rel(filePath)}`);
  }
}

function isPathOutside(parent, candidate) {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate));
  return (
    path.isAbsolute(relative) ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`)
  );
}

function assertSafeDestinationPath(boundary, candidate, label) {
  const resolvedBoundary = path.resolve(boundary);
  const resolvedCandidate = path.resolve(candidate);
  if (isPathOutside(resolvedBoundary, resolvedCandidate)) {
    throw new Error(
      `Unsafe hydration destination (${label}) escapes ${rel(resolvedBoundary)}: ${rel(resolvedCandidate)}`,
    );
  }

  let current = resolvedBoundary;
  const relative = path.relative(resolvedBoundary, resolvedCandidate);
  const components = relative ? relative.split(path.sep) : [];
  for (const component of components) {
    current = path.join(current, component);
    let stats;
    try {
      stats = fs.lstatSync(current);
    } catch (error) {
      if (error?.code === 'ENOENT') break;
      throw error;
    }
    if (stats.isSymbolicLink()) {
      throw new Error(
        `Unsafe hydration destination (${label}) contains a symlink or junction: ${rel(current)}`,
      );
    }
  }
}

function assertDistinctRealpaths(source, target, label) {
  const sourceRealpath = fs.realpathSync.native(source);
  let targetRealpath;
  try {
    targetRealpath = fs.realpathSync.native(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  const normalize = (value) =>
    process.platform === 'win32' ? value.toLowerCase() : value;
  if (normalize(sourceRealpath) === normalize(targetRealpath)) {
    throw new Error(
      `Unsafe hydration destination (${label}) resolves to its source: ${rel(target)}`,
    );
  }
}

async function copyDir(source, target, label = 'directory', { link } = {}) {
  assertExists(source, 'source directory');
  assertSafeDestinationPath(standaloneDir, target, label);
  assertDistinctRealpaths(source, target, label);
  fs.rmSync(target, { recursive: true, force: true });
  await copyDirectory(source, target, {
    filter: (input) => isDeploymentFile(path.relative(root, input)),
    link,
  });
}

// Discovery follows server.js's literal requires; the bundles follow
// serverRuntimeBundles.js. A package only a bundle imports would be missing
// from the image, and the runtime would fail to load after READY.
function assertBundlePackagesDiscovered(externals, requests) {
  const discovered = new Set(requests);
  const missing = externals.filter((request) => !discovered.has(request));
  if (missing.length > 0) {
    throw new Error(
      `Prebuilt server runtime imports packages that runtime package discovery did not find: ${missing.join(', ')}. server.js must keep a literal require of every prebuilt entry (packages/server/src/lib/server/serverRuntimeBundles.js) so discovery follows the same graph.`,
    );
  }
}

function extractNextConfig(generatedServer) {
  const match = generatedServer.match(
    /const nextConfig = (\{[\s\S]*?\})\s*\r?\n\s*process\.env\.__NEXT_PRIVATE_STANDALONE_CONFIG/,
  );
  if (!match) {
    throw new Error(
      'Unable to extract resolved Next standalone config from generated server.js.',
    );
  }
  const parsed = JSON.parse(match[1]);
  return JSON.stringify(parsed, null, 2);
}

async function copyRuntimeLoaders(runtimePackages) {
  for (const source of runtimePackages) {
    const relative = path.relative(root, source);
    await copyDir(
      source,
      path.join(standaloneDir, relative),
      `runtime package ${relative}`,
    );
  }
}

// public/ is hard-linked: thousands of checkout files whose copying
// was most of this step. Nothing writes into the image, deleting it only drops
// links, and Docker COPY, artifact uploads and electron-builder only read them. Git replaces files, so a checkout leaves the
// image alone; an in-place edit after the build shows until the next build.
const linkCheckoutFiles = { link: true };

async function copyPublicAssets() {
  await copyDir(
    path.join(root, 'public'),
    path.join(standaloneDir, 'public'),
    'public assets',
    linkCheckoutFiles,
  );
  assertExists(
    path.join(
      standaloneDir,
      'public',
      'data',
      'units',
      'battlemechs',
      'index.json',
    ),
    'standalone BattleMech unit catalog',
  );
}

function copyRuntimeFile(relative, label) {
  const source = path.join(root, relative);
  const target = path.join(standaloneDir, relative);
  assertExists(source, label);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  assertExists(target, `standalone ${label}`);
}

async function copyNextStaticAssets() {
  await copyDir(
    path.join(nextDir, 'static'),
    path.join(standaloneDir, '.next', 'static'),
    'Next static assets',
  );
  assertExists(
    path.join(standaloneDir, '.next', 'static', 'chunks'),
    'standalone Next static chunks',
  );
}

// Next traces some TypeScript into the image, which nothing there can load. Any
// other file it traced is one the app may read: it stays, and
// package-contents.mjs reports it until it is listed in imageSourceFiles.
function dropTracedTypeScript() {
  for (const name of ['src', 'packages']) {
    const directory = path.join(standaloneDir, name);
    if (!fs.existsSync(directory)) continue;
    for (const entry of fs.readdirSync(directory, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (entry.isFile() && /\.[cm]?tsx?$/.test(entry.name))
        fs.rmSync(path.join(entry.parentPath, entry.name));
    }
  }
}

function validateHydrationDestinations(runtimePackages = []) {
  assertSafeDestinationPath(root, standaloneDir, 'Next standalone output');

  const destinations = [
    [standaloneConfigPath, 'standalone config'],
    [generatedServerPath, 'standalone server'],
    [path.join(standaloneDir, 'tsconfig.json'), 'standalone TypeScript config'],
    ...['src', 'packages', ...imageSourceFiles].map((source) => [
      path.join(standaloneDir, source),
      `server source ${source}`,
    ]),
    [
      path.join(standaloneDir, SERVER_RUNTIME_BUNDLE_DIR),
      'prebuilt server runtime',
    ],
    ...runtimeModuleDirs.map((dirName) => [
      path.join(standaloneDir, 'node_modules', dirName),
      `runtime loader ${dirName}`,
    ]),
    ...runtimePackages.map((source) => [
      path.join(standaloneDir, path.relative(root, source)),
      `runtime package ${rel(source)}`,
    ]),
    [path.join(standaloneDir, 'public'), 'public assets'],
    [path.join(standaloneDir, '.next', 'static'), 'Next static assets'],
  ];

  for (const [destination, label] of destinations) {
    assertSafeDestinationPath(standaloneDir, destination, label);
  }

  const sourceTargetPairs = [
    ...imageSourceFiles.map((source) => [
      path.join(root, source),
      path.join(standaloneDir, source),
      `server source ${source}`,
    ]),
    ...runtimeModuleDirs.map((dirName) => [
      path.join(root, 'node_modules', dirName),
      path.join(standaloneDir, 'node_modules', dirName),
      `runtime loader ${dirName}`,
    ]),
    ...runtimePackages.map((source) => [
      source,
      path.join(standaloneDir, path.relative(root, source)),
      `runtime package ${rel(source)}`,
    ]),
    [
      path.join(root, 'public'),
      path.join(standaloneDir, 'public'),
      'public assets',
    ],
    [
      path.join(nextDir, 'static'),
      path.join(standaloneDir, '.next', 'static'),
      'Next static assets',
    ],
  ];
  for (const [source, target, label] of sourceTargetPairs) {
    assertDistinctRealpaths(source, target, label);
  }
}

async function main() {
  if (nextDir === root || !nextDir.startsWith(`${root}${path.sep}`)) {
    throw new Error('Next output directory escaped the repository root.');
  }
  assertExists(standaloneDir, 'Next standalone output');
  assertExists(generatedServerPath, 'generated Next standalone server');
  assertExists(path.join(nextDir, 'static'), 'Next static assets');
  assertExists(path.join(root, 'server.js'), 'custom multiplayer server');
  assertExists(path.join(root, 'tsconfig.json'), 'TypeScript config');
  assertExists(path.join(root, 'public'), 'public assets');
  assertExists(path.join(root, 'src'), 'source tree');
  assertExists(path.join(root, 'node_modules', 'ws'), 'WebSocket runtime');
  validateHydrationDestinations();
  const preflightSource = createPackageSourcePreflight(root);
  const runtimePackages = await collectRuntimePackages(
    root,
    runtimeModuleDirs,
    preflightSource,
  );
  for (const file of runtimePackages.files) {
    if (!isDeploymentFile(rel(file))) {
      throw new Error(
        `Required runtime input excluded by deployment policy: ${rel(file)}`,
      );
    }
    if (!isPathOutside(nextDir, file)) {
      throw new Error(
        `Runtime input comes from generated Next output: ${rel(file)}`,
      );
    }
  }
  validateHydrationDestinations([
    ...runtimePackages.directories,
    ...runtimePackages.files,
  ]);
  const aliasRoot = path.join(
    standaloneDir,
    path.relative(root, nextDir),
    'node_modules',
  );
  assertSafeDestinationPath(
    standaloneDir,
    aliasRoot,
    'Turbopack external aliases',
  );
  const turbopackExternals = collectTurbopackExternals(
    root,
    aliasRoot,
    standaloneDir,
    preflightSource,
  );

  // Match by realpath: Windows cwd keeps typed casing, junction targets do not.
  const closureByRealpath = new Map(
    runtimePackages.directories.map((directory) => [
      fs.realpathSync.native(directory),
      directory,
    ]),
  );
  for (const external of turbopackExternals) {
    if (!external.canForwardNativeEntry) continue;
    external.canonicalDirectory = closureByRealpath.get(
      fs.realpathSync.native(external.source),
    );
    if (!external.canonicalDirectory) {
      throw new Error(
        `Native Turbopack external has no canonical runtime package; refusing a second native copy: ${rel(external.target)}`,
      );
    }
  }

  const generatedServer = fs.readFileSync(generatedServerPath, 'utf8');
  const nextConfigJson =
    generatedServer.includes('const nextConfig =') &&
    generatedServer.includes('startServer')
      ? extractNextConfig(generatedServer)
      : fs.existsSync(standaloneConfigPath)
        ? fs.readFileSync(standaloneConfigPath, 'utf8').trim()
        : null;
  if (!nextConfigJson) {
    throw new Error(
      'Unable to extract or reuse the resolved Next standalone config.',
    );
  }

  // Drop the previous bundles before the first image write: if hydration then
  // fails, server.js refuses to start instead of silently loading bundles
  // built from older sources.
  const serverRuntimeDir = path.join(standaloneDir, SERVER_RUNTIME_BUNDLE_DIR);
  fs.rmSync(serverRuntimeDir, { recursive: true, force: true });
  const battleValues = storeBattleValues(root, standaloneDir);
  // Awaited below; a failure of an earlier step is reported first.
  battleValues.catch(() => undefined);
  fs.writeFileSync(standaloneConfigPath, `${nextConfigJson}\n`);
  fs.copyFileSync(
    path.join(root, 'server.js'),
    path.join(standaloneDir, 'server.js'),
  );
  fs.copyFileSync(
    path.join(root, 'tsconfig.json'),
    path.join(standaloneDir, 'tsconfig.json'),
  );
  dropTracedTypeScript();
  for (const source of imageSourceFiles)
    copyRuntimeFile(source, `server source ${source}`);
  await copyRuntimeLoaders(runtimePackages.directories);
  for (const source of runtimePackages.files) {
    copyRuntimeFile(
      path.relative(root, source),
      `runtime repository input ${rel(source)}`,
    );
  }
  for (const {
    source,
    target,
    canForwardNativeEntry,
    canonicalDirectory,
  } of turbopackExternals) {
    // Remove only Next's preflighted link; copyDir then validates a physical
    // destination. Absolute checkout links cannot ship in a portable image.
    fs.unlinkSync(target);
    if (canForwardNativeEntry) {
      // A CommonJS native entry must use the canonical package, so that both
      // imports load one binding.
      assertSafeDestinationPath(standaloneDir, target, 'native external entry');
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(
        path.join(target, 'package.json'),
        JSON.stringify({ private: true, main: 'index.cjs' }),
      );
      const canonical = path.join(
        standaloneDir,
        path.relative(root, canonicalDirectory),
      );
      const request = path
        .relative(target, canonical)
        .replaceAll(path.sep, '/');
      fs.writeFileSync(
        path.join(target, 'index.cjs'),
        `module.exports = require(${JSON.stringify(request)});\n`,
      );
    } else {
      await copyDir(source, target, 'Turbopack external package');
    }
  }
  await copyPublicAssets();
  await copyNextStaticAssets();
  // server.js loads these: the image has no TypeScript loader.
  let serverRuntime;
  try {
    serverRuntime = await bundleServerRuntime(root, standaloneDir, {
      mapsNameImage: true,
    });
    assertBundlePackagesDiscovered(
      serverRuntime.externals,
      runtimePackages.requests,
    );
    await battleValues;
  } catch (error) {
    fs.rmSync(serverRuntimeDir, { recursive: true, force: true });
    throw error;
  }

  pruneDeploymentFiles(standaloneDir);

  const requireStandalone = createRequire(generatedServerPath);
  for (const request of runtimePackages.requests) {
    const resolved = requireStandalone.resolve(request);
    if (isPathOutside(standaloneDir, resolved)) {
      throw new Error(
        `Runtime package ${request} resolved outside standalone output: ${resolved}`,
      );
    }
  }

  // Every native binding left in the image must load with the libraries the
  // image carries (PARITY-PLAN 1.0.53: sharp shipped without libvips).
  if (process.env[NATIVE_CHECK_SKIP_ENV] === '1') {
    console.log(
      `[hydrate] native load check skipped (${NATIVE_CHECK_SKIP_ENV}=1, fixture only)`,
    );
  } else {
    assertNativeBindingsLoad(standaloneDir);
  }

  // server.js hands the socket to the server module both servers run on.
  const hydratedServer = fs.readFileSync(generatedServerPath, 'utf8');
  const hydratedHttpServer = fs.readFileSync(
    path.join(
      standaloneDir,
      'packages/server/src/lib/server/multiplayerHttpServer.js',
    ),
    'utf8',
  );
  if (
    !hydratedServer.includes('multiplayerHttpServer.js') ||
    !hydratedHttpServer.includes('/api/multiplayer/socket') ||
    !hydratedHttpServer.includes("server.on('upgrade'")
  ) {
    throw new Error(
      'Hydrated standalone server is missing multiplayer upgrade wiring.',
    );
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        hydratedStandaloneServer: rel(generatedServerPath),
        nextConfig: rel(standaloneConfigPath),
        runtimeLoaders: runtimeModuleDirs,
        runtimePackages: runtimePackages.directories.map(rel),
        publicAssets: rel(path.join(standaloneDir, 'public')),
        nextStaticAssets: rel(path.join(standaloneDir, '.next', 'static')),
        imageSourceFiles,
        serverRuntime: serverRuntime.files.map(rel),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(
    JSON.stringify(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        hint: 'Run npm run build first so .next/standalone/server.js exists, then hydrate the standalone multiplayer server.',
      },
      null,
      2,
    ),
  );
  process.exit(1);
});
