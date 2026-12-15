/**
 * @spec openspec/specs/campaign-persistence/spec.md
 * Builds the page-side owner bundle in memory with the repo's esbuild and
 * wraps it so its module code runs with browser globals shadowed. Only the
 * storage handles the adapter captures before loading reach the owners.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Global the wrapper defines on the page: `{ api, handles }`, frozen. */
export const PAGE_GLOBAL = '__phase5BrowserCopy';

const BUNDLE_GLOBAL = '__phase5Owners';

/**
 * Global-object names, bound to one private empty sandbox object: modules
 * that keep registries on `globalThis` (zod) still load, but cannot reach
 * the real window through it.
 */
const SANDBOX_GLOBALS = ['window', 'self', 'globalThis'] as const;

/** Names a module could use to reach storage, the network or the page. */
const SHADOWED_GLOBALS = [
  'document',
  'location',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'caches',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'Worker',
  'SharedWorker',
  'BroadcastChannel',
  'Image',
  'importScripts',
  'open',
  'top',
  'parent',
  'frames',
  'opener',
  'process',
] as const;

function scriptDirectory(): string {
  return typeof __dirname === 'string'
    ? __dirname
    : dirname(fileURLToPath(import.meta.url));
}

let cached: Promise<string> | null = null;

async function buildBundle(): Promise<string> {
  const here = scriptDirectory();
  const repoRoot = resolve(here, '..', '..', '..');
  const { build } = await import('esbuild');
  const result = await build({
    absWorkingDir: repoRoot,
    entryPoints: [join(here, 'pageEntry.ts')],
    tsconfig: join(repoRoot, 'tsconfig.json'),
    bundle: true,
    write: false,
    format: 'iife',
    globalName: BUNDLE_GLOBAL,
    platform: 'browser',
    target: 'chrome120',
    legalComments: 'none',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const [output] = result.outputFiles;
  if (!output) throw new Error('Page bundle produced no output');
  return output.text;
}

/** In-memory owner bundle, built once per process on first use. */
export function ownerBundle(): Promise<string> {
  cached ??= buildBundle().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}

/**
 * Expression that captures the page's real handles, evaluates the bundle
 * with SANDBOX_GLOBALS bound to a private empty object, every name in
 * SHADOWED_GLOBALS bound to `undefined` and `this` to an empty frozen
 * object, and returns the exported owner names.
 */
export function loaderExpression(bundle: string): string {
  return `(() => {
  const handles = Object.freeze({ localStorage: window.localStorage, indexedDB: window.indexedDB });
  const sandbox = Object.create(null);
  const api = (function (${[...SANDBOX_GLOBALS, ...SHADOWED_GLOBALS].join(', ')}) {
${bundle}
return ${BUNDLE_GLOBAL};
  }).call(Object.freeze(Object.create(null)), ${SANDBOX_GLOBALS.map(() => 'sandbox').join(', ')});
  Object.defineProperty(window, ${JSON.stringify(PAGE_GLOBAL)}, {
    value: Object.freeze({ api, handles }),
  });
  return Object.keys(api).sort();
})()`;
}
