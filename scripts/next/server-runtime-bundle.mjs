import { build } from 'esbuild';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} = require('../../src/lib/server/serverRuntimeBundles.js');

/**
 * Prebuild each TypeScript entry server.js loads into one CommonJS file under
 * `<imageDir>/server-runtime/`, so a standalone server never compiles
 * TypeScript at start. Packages stay external: the runtime package closure
 * (runtime-packages.mjs) already ships them, and Next keeps its own copies.
 * The tsconfig is the same one tsx reads, so paths, JSX and class-field
 * semantics match the sources `npm run dev` loads.
 * @param {string} sourceDir directory holding the entries and tsconfig.json;
 *   hydration passes the image itself, so source maps name its own src/
 * @param {string} imageDir directory that receives server-runtime/
 * @returns {Promise<{ files: string[], externals: string[] }>} the written
 *   bundle paths, and the package requests the bundles leave external
 */
export async function bundleServerRuntime(sourceDir, imageDir) {
  const outDir = path.join(imageDir, SERVER_RUNTIME_BUNDLE_DIR);
  const files = [];
  const externals = new Set();
  for (const { entry, output } of Object.values(SERVER_RUNTIME_BUNDLES)) {
    const outfile = path.join(outDir, output);
    const { metafile, warnings } = await build({
      absWorkingDir: sourceDir,
      entryPoints: [path.join(sourceDir, entry)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      // Node 22 is the floor for CI, the Docker image and Electron 43.
      target: 'node22',
      packages: 'external',
      tsconfig: path.join(sourceDir, 'tsconfig.json'),
      // Sources are relative to outfile: ../src/... when sourceDir is the image.
      sourcemap: 'inline',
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
    for (const { imports } of Object.values(metafile.outputs)) {
      for (const { path: request, external } of imports) {
        if (external && !isBuiltin(request)) externals.add(request);
      }
    }
    files.push(outfile);
  }
  return { files, externals: [...externals].sort() };
}
