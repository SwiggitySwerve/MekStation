import { build } from 'esbuild';
import { createRequire } from 'node:module';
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
 * @param {string} root checkout root holding the entries and tsconfig.json
 * @param {string} imageDir directory that receives server-runtime/
 * @returns {Promise<string[]>} the written bundle paths
 */
export async function bundleServerRuntime(root, imageDir) {
  const outDir = path.join(imageDir, SERVER_RUNTIME_BUNDLE_DIR);
  const written = [];
  for (const { entry, output } of Object.values(SERVER_RUNTIME_BUNDLES)) {
    const outfile = path.join(outDir, output);
    await build({
      absWorkingDir: root,
      entryPoints: [path.join(root, entry)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      // Node 22 is the floor for CI, the Docker image and Electron 43.
      target: 'node22',
      packages: 'external',
      tsconfig: path.join(root, 'tsconfig.json'),
      // Stack traces keep pointing at src/, which the image carries.
      sourcemap: 'inline',
      sourcesContent: false,
      logLevel: 'silent',
    });
    written.push(outfile);
  }
  return written;
}
