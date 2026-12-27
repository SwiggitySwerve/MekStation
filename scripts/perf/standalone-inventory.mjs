import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { nativeModules } from '../../desktop/scripts/electron-native-modules.js';
import { checkServerRuntime } from '../ci/check-server-runtime.mjs';
import {
  findMissingAssets,
  getExpectedAssets,
} from '../mm-data/asset-list.mjs';
import { imageSourceFiles } from '../next/deployment-files.mjs';
import {
  findNativeBindings,
  nativeLoadFailures,
} from '../next/native-bindings.mjs';

export const serverEnv = imageSourceFiles.find((file) =>
  file.endsWith('/server.env'),
);
const text = (file) => fs.readFileSync(file, 'utf8').trim();
const project = path.resolve(import.meta.dirname, '../..');

// Check the disposable copy before starting any code from it. server.js assigns
// config.env to process.env after spawn, so only build identity belongs there.
export function checkImage(cwd, env) {
  const read = (file) => text(path.join(cwd, file));
  const config = JSON.parse(read('server.next-config.json'));
  const identity =
    /^(?:BUILD_TIME|(?:NEXT_PUBLIC_)?(?:APP_VERSION|BUILD_NUMBER|BUILD_VERSION|GIT_SHA)|CATALOG_FINGERPRINT|NEXT_PUBLIC_RULES_FINGERPRINT)$/;
  if (
    config.output !== 'standalone' ||
    typeof config.distDir !== 'string' ||
    path.normalize(config.distDir) !== '.next' ||
    !config.env ||
    typeof config.env !== 'object' ||
    Array.isArray(config.env) ||
    Object.keys(config.env).some((key) => !identity.test(key))
  )
    return 'config';
  if (
    imageSourceFiles.some(
      (file) =>
        !fs.statSync(path.join(cwd, file), { throwIfNoEntry: false })?.isFile(),
    ) ||
    read(serverEnv).replaceAll('\r\n', '\n') !==
      text(path.join(project, serverEnv)).replaceAll('\r\n', '\n')
  )
    return 'server-files';
  if (checkServerRuntime([cwd]).length) return 'runtime-bundles';

  const files = findNativeBindings(cwd);
  for (const { name, runtimeBinding } of nativeModules) {
    if (!files.includes(path.join(cwd, 'node_modules', name, runtimeBinding)))
      return 'native-missing';
  }
  if (nativeLoadFailures(cwd, files, { cwd, env, timeout: 10000 }).length)
    return 'native-load';
  return null;
}

function payload(root) {
  const groups = Object.create(null);
  const total = { files: 0, bytes: 0 };
  for (const item of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!item.isFile()) continue;
    const file = path.join(item.parentPath, item.name);
    const parts = path.relative(root, file).split(path.sep);
    const key = ['public', '.next'].includes(parts[0])
      ? parts.slice(0, 2).join('/')
      : parts[0];
    const group = (groups[key] ??= { files: 0, bytes: 0 });
    const size = fs.statSync(file).size;
    group.bytes += size;
    group.files++;
    total.bytes += size;
    total.files++;
  }
  return { total, groups };
}

// Next initial JS only. Count shared files once per route and gzip each
// independently, as separate requests would transfer them.
function routeChunks(next) {
  const { pages } = JSON.parse(text(path.join(next, 'build-manifest.json')));
  const missingKeyRoutes = [];
  const routes = {};
  const cache = new Map();
  const shared = Array.isArray(pages?.['/_app']) ? pages['/_app'] : [];
  for (const route of [
    '/_app',
    '/',
    '/multiplayer',
    '/gameplay/games/[id]',
    '/gameplay/miniatures',
    '/gameplay/campaigns',
    '/audit/timeline',
    '/gameplay/campaigns/[id]',
  ]) {
    const entries = pages?.[route];
    if (
      !Array.isArray(entries) ||
      !entries.every((file) => typeof file === 'string') ||
      !entries.some((file) => file.endsWith('.js'))
    ) {
      missingKeyRoutes.push(route);
      continue;
    }
    const chunks = new Set(
      [...shared, ...entries].filter(
        (file) => typeof file === 'string' && file.endsWith('.js'),
      ),
    );
    let rawBytes = 0;
    let gzipBytes = 0;
    for (const file of chunks) {
      if (
        !file.startsWith('static/') ||
        file.includes('\\') ||
        file.includes(':') ||
        file.split('/').includes('..')
      ) {
        throw new Error('Invalid chunk path');
      }
      if (!cache.has(file)) {
        const data = fs.readFileSync(path.join(next, file));
        cache.set(file, { raw: data.length, gzip: gzipSync(data).length });
      }
      rawBytes += cache.get(file).raw;
      gzipBytes += cache.get(file).gzip;
    }
    routes[route] = { chunkCount: chunks.size, rawBytes, gzipBytes };
  }
  return { routes, missingKeyRoutes };
}

export function collectInventory(root) {
  const expected = getExpectedAssets(
    JSON.parse(text(path.join(project, 'config/mm-data-assets.json'))),
  );
  const missing = findMissingAssets(
    expected,
    path.join(root, 'public/record-sheets'),
  );
  return {
    payload: payload(root),
    recordSheets: { expected: expected.length, missing: missing.length },
    routeChunks: routeChunks(path.join(root, '.next')),
  };
}
