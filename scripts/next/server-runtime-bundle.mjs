import { build } from 'esbuild';
import fs from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';

import {
  assertServerRuntimeGraphSafe,
  SERVER_RUNTIME_GRAPH_ALLOWLIST,
} from './server-runtime-graph-guard.mjs';

const require = createRequire(import.meta.url);
const {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} = require('../../packages/server/src/lib/server/serverRuntimeBundles.js');

/**
 * Prebuild each TypeScript entry server.js loads into one CommonJS file under
 * `<imageDir>/server-runtime/`, so a standalone server never compiles
 * TypeScript at start. Packages stay external: the runtime package closure
 * (runtime-packages.mjs) already ships them, and Next keeps its own copies.
 * The tsconfig is the same one tsx reads, so paths, JSX and class-field
 * semantics match the sources `npm run dev` loads.
 * @param {string} sourceDir directory holding the entries and tsconfig.json
 * @param {string} imageDir directory that receives server-runtime/
 * @param {{
 *   bundles?: Record<string, { entry: string, output: string, map?: string }>,
 *   allowlist?: { file: string, construct: string, reason: string }[],
 *   mapsNameImage?: boolean,
 * }} [options] other entries, a fixture allowlist (tests only), and whether the
 *   source maps name each source by its place under imageDir instead of
 *   sourceDir: an installed app has no checkout, so its stack traces must not
 *   name the folder it was built in
 * @returns {Promise<{ files: string[], externals: string[] }>} the written
 *   bundle paths, and the package requests the bundles leave external
 */
export async function bundleServerRuntime(
  sourceDir,
  imageDir,
  {
    bundles = SERVER_RUNTIME_BUNDLES,
    allowlist = SERVER_RUNTIME_GRAPH_ALLOWLIST,
    mapsNameImage = false,
  } = {},
) {
  const outDir = path.join(imageDir, SERVER_RUNTIME_BUNDLE_DIR);
  const files = [];
  const externals = new Set();
  const inputs = new Set();
  for (const { entry, output, map } of Object.values(bundles)) {
    const outfile = path.join(outDir, output);
    const { metafile, outputFiles, warnings } = await build({
      absWorkingDir: sourceDir,
      entryPoints: [path.join(sourceDir, entry)],
      // Not written here: esbuild only makes the source paths relative to it.
      outfile: mapsNameImage
        ? path.join(sourceDir, SERVER_RUNTIME_BUNDLE_DIR, output)
        : outfile,
      write: false,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      // Electron 43 runs Node 24, the oldest that runs this bundle; CI and the
      // Docker image run the newer Node of .nvmrc.
      target: 'node24',
      packages: 'external',
      tsconfig: path.join(sourceDir, 'tsconfig.json'),
      // esbuild names a linked map `<output>.map`.
      sourcemap: map ? 'linked' : 'inline',
      sourcesContent: false,
      logLevel: 'silent',
      metafile: true,
    });
    // A warning marks code that would run differently from the bundle than
    // from src/, such as import.meta, which is empty in CommonJS output.
    if (warnings.length > 0) {
      throw new Error(
        `esbuild warned while prebuilding ${entry}: ${warnings
          .map(
            ({ text, location }) =>
              `${text}${location ? ` (${location.file}:${location.line})` : ''}`,
          )
          .join('; ')}`,
      );
    }
    for (const input of Object.keys(metafile.inputs)) inputs.add(input);
    for (const { imports } of Object.values(metafile.outputs)) {
      for (const { path: request, external } of imports) {
        if (external && !isBuiltin(request)) externals.add(request);
      }
    }
    fs.mkdirSync(outDir, { recursive: true });
    // The bundle, and its map when that is a file of its own.
    for (const { path: built, contents } of outputFiles)
      fs.writeFileSync(path.join(outDir, path.basename(built)), contents);
    files.push(outfile);
  }
  // esbuild bundles these without a warning, but they change meaning once bundled.
  assertServerRuntimeGraphSafe(sourceDir, [...inputs], allowlist);
  return { files, externals: [...externals].sort() };
}
