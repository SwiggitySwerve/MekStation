import fs from 'node:fs';
import path from 'node:path';
import picomatch from 'picomatch';

import { nativeModules } from '../../desktop/scripts/electron-native-modules.js';
import {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} from '../../packages/server/src/lib/server/serverRuntimeBundles.js';

const matchServerMap = `${SERVER_RUNTIME_BUNDLE_DIR}/${SERVER_RUNTIME_BUNDLES.multiplayerRuntime.map}`;

const nativeOutputs = nativeModules.map(({ name, runtimeBinding }) => {
  const file = `node_modules/${name}/${runtimeBinding.replaceAll('\\', '/')}`;
  return { file, root: path.posix.dirname(file) };
});

// Build traces and development material are inputs to packaging, not runtime
// assets. Keep this list shared by tracing, hydration and Electron packaging.
export const deploymentTraceExcludes = [
  // Never trace a previous desktop build or its caches back into the image.
  './desktop/{dist,release,release-test,.tmp,.electron-cache,.electron-native-cache}{,/**/*}',
  // Saves of whoever builds here; Next traced their `-wal` files into the image.
  './{data,simulation-reports}{,/**/*}',
  // Hydration owns the complete public copy; avoid tracing it for every route.
  './public/**/*',
  // The home device backup uses SQLite helpers. Their guide is for operators.
  './packages/server/src/services/persistence/cutover/sqlite/README.md',
  '**/*.nft.json',
  '**/*.map',
  '**/*.d.{ts,mts,cts}',
  '**/__tests__/**',
  '**/__mocks__/**',
  '**/*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs}',
  // Retain documentation and notices, which some packages combine.
  '**/node_modules/**/{test,tests,examples}/**',
  // The API uses its platform package binary; this duplicate serves the CLI.
  '**/node_modules/esbuild/bin/esbuild{,.exe}',
  // Images are unoptimized (next.config.ts), so sharp never loads at runtime;
  // Next's trace carried its binding without libvips (PARITY-PLAN 1.0.53).
  '**/node_modules/sharp{,/**}',
  '**/node_modules/@img{,/**}',
  ...nativeModules.flatMap(({ name, buildSources }) =>
    buildSources.map((source) => `**/node_modules/${name}/${source}{,/**}`),
  ),
  ...nativeOutputs.map(({ root }) => `**/${root}/**`),
];

/**
 * Every file an image may hold under src/ and packages/: what server.js
 * requires directly, and the env file its start command names. All other code is
 * in the Next build or in server-runtime/.
 * Hydration copies these and package-contents.mjs refuses any other.
 */
export const imageSourceFiles = [
  'devClientMiddlewareManifest.js',
  'multiplayerHttpServer.js',
  'reservedPorts.js',
  'server.env',
  'serverRuntimeBundles.js',
  'socketCredential.js',
].map((name) => `packages/server/src/lib/server/${name}`);

const excluded = picomatch(deploymentTraceExcludes, { dot: true });

/** @param {string} relative */
export function isDeploymentFile(relative) {
  const normalized = relative.replaceAll('\\', '/');
  // Every public file and path must stay byte-identical, including catalogs.
  if (normalized === 'public' || normalized.startsWith('public/')) return true;
  // The only source map an image needs: stack traces name src/ files with it.
  if (normalized === matchServerMap) return true;
  const native = nativeOutputs.find(
    ({ root }) => normalized === root || normalized.startsWith(`${root}/`),
  );
  if (native) {
    // Keep the binding this platform loads and its folder, not the binaries of
    // other platforms.
    return (
      normalized === native.file || native.file.startsWith(`${normalized}/`)
    );
  }
  return !excluded(normalized) && !excluded(`./${normalized}`);
}

/** Remove non-runtime inputs from an already isolated, physical output tree.
 * @param {string} root
 */
export function pruneDeploymentFiles(root) {
  if (fs.lstatSync(root).isSymbolicLink()) {
    throw new Error(`Deployment root must be a physical directory: ${root}`);
  }
  let removed = 0;
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      // Never follow a link into a checkout, native cache or another image.
      if (entry.isSymbolicLink()) continue;
      if (!isDeploymentFile(path.relative(root, file))) {
        fs.rmSync(file, { recursive: entry.isDirectory(), force: true });
        removed++;
      } else if (entry.isDirectory()) {
        visit(file);
      }
    }
  }
  visit(root);
  return removed;
}

/** A developer's downloaded models must never travel with a desktop update.
 * The committed manifests still ship, along with the rest of public/.
 */
export function isDesktopPublicFile(relative) {
  return !/^miniature(?:s|-mounts|-weapons)\/(?!manifest\.json$)/.test(
    relative.replaceAll('\\', '/'),
  );
}
