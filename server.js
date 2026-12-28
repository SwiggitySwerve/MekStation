/* eslint-disable */
/**
 * The app's server: Next.js (dev or prod) with the multiplayer WebSocket on
 * the same HTTP port. Keeps the Pages Router HMR + serverless-style API routes
 * intact.
 *
 * This file owns what is particular to Next: the standalone layout, how the
 * TypeScript runtime is loaded, and handing requests and the hot-reload upgrade
 * to Next. The listen address, the start-up refusals, the same-host check, the
 * credential check and the socket belong to
 * packages/server/src/lib/server/multiplayerHttpServer.js, which the server
 * without Next (packages/server/src/lib/server/startApiServer.ts) runs on too.
 *
 *   - `npm run dev` routes through this file. Production/package
 *     reachability is tracked separately because `next start` and the
 *     standalone build can still shadow this custom upgrade handler.
 */

const fs = require('node:fs');
const path = require('node:path');

process.env.BASELINE_BROWSER_MAPPING_IGNORE_OLD_DATA ??= 'true';
process.env.BROWSERSLIST_IGNORE_OLD_DATA ??= 'true';

const STANDALONE_NEXT_CONFIG_PATH = path.join(
  __dirname,
  'server.next-config.json',
);
const nextDir = path.join(__dirname, '.next');
const hasPackagedConfig = fs.existsSync(STANDALONE_NEXT_CONFIG_PATH);
const hasNextDir = fs.existsSync(nextDir) && fs.statSync(nextDir).isDirectory();
if (hasPackagedConfig && !hasNextDir) {
  console.error('[mp-boot] packaged layout incomplete');
  process.exit(1);
}
const isStandaloneRuntime = hasPackagedConfig && hasNextDir;
let standaloneNextConfig = null;

if (isStandaloneRuntime) {
  process.env.NODE_ENV = 'production';
  process.chdir(__dirname);
  try {
    standaloneNextConfig = JSON.parse(
      fs.readFileSync(STANDALONE_NEXT_CONFIG_PATH, 'utf8'),
    );
    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG =
      JSON.stringify(standaloneNextConfig);
    // The version and fingerprints of this build. Next writes them into the
    // code it builds itself; the match server is bundled separately.
    Object.assign(process.env, standaloneNextConfig.env);
  } catch (err) {
    console.error('[mp-boot] failed to read standalone Next config', err);
    process.exit(1);
  }
}

const {
  resolveListener,
  startMultiplayerHttpServer,
} = require('./packages/server/src/lib/server/multiplayerHttpServer.js');

// Before Next loads: a refused address, port or fault configuration must stop
// the process without it.
const { hostname, port } = resolveListener({ packaged: isStandaloneRuntime });

const next = require('next');
const {
  serveDevClientMiddlewareManifest,
} = require('./packages/server/src/lib/server/devClientMiddlewareManifest.js');

const dev =
  process.env.NODE_ENV !== 'production' &&
  !isStandaloneRuntime &&
  process.env.npm_lifecycle_event !== 'start';
const appDir = isStandaloneRuntime ? __dirname : process.cwd();

const app = next({
  dev,
  hostname,
  port,
  dir: appDir,
  ...(standaloneNextConfig ? { conf: standaloneNextConfig } : {}),
});
const handle = app.getRequestHandler();

let starting = true;

/**
 * A standalone image carries the TypeScript this server loads prebuilt by
 * hydration (packages/server/src/lib/server/serverRuntimeBundles.js): compiling
 * about 1,100 modules at start missed the readiness window under CPU load. The
 * image carries no TypeScript loader, so a missing bundle stops the start. Once
 * the server listens it only throws: the player who needed the bundle is told,
 * everybody else plays on, and the next one tries again.
 */
function prebuiltServerRuntimeFile(name) {
  const {
    SERVER_RUNTIME_BUNDLE_DIR,
    SERVER_RUNTIME_BUNDLES,
  } = require('./packages/server/src/lib/server/serverRuntimeBundles.js');
  const file = path.join(
    __dirname,
    SERVER_RUNTIME_BUNDLE_DIR,
    SERVER_RUNTIME_BUNDLES[name].output,
  );
  if (!fs.existsSync(file)) {
    const missing = `[mp-boot] prebuilt server runtime missing: ${file}. This copy of the app is damaged: install it again, or run \`npm run build\` in a checkout.`;
    if (!starting) throw new Error(missing);
    console.error(missing);
    process.exit(1);
  }
  return file;
}

/**
 * Load one of the bundles. Returns null outside an image, as under
 * `npm run dev`, and the caller loads the sources through tsx.
 */
function requirePrebuiltServerRuntime(name) {
  if (!isStandaloneRuntime) return null;
  const file = prebuiltServerRuntimeFile(name);
  // The bundles have source maps into this image's src/, so stack traces name
  // its source files.
  process.setSourceMapsEnabled(true);
  return require(file);
}

let typeScriptLoads = false;

/**
 * Let Node load the TypeScript sources and their `@/` names. The first hook
 * covers `require`; without the second, every `import()` in those sources
 * fails with ERR_MODULE_NOT_FOUND. Both give out the same module instances.
 */
function loadTypeScript() {
  if (typeScriptLoads) return;
  typeScriptLoads = true;
  require('tsx/cjs');
  require('tsx/esm/api').register();
}

/**
 * Load the multiplayer runtime. `server.js` is CommonJS while
 * the authoritative host/registry live in TypeScript with `@/` aliases,
 * so outside a standalone image the custom server installs the repo-local
 * `tsx` require hook before loading those modules.
 */
function loadServerRuntime() {
  const prebuilt = requirePrebuiltServerRuntime('multiplayerRuntime');
  if (prebuilt) return prebuilt;
  loadTypeScript();
  return require('./packages/server/src/lib/server/customServerRuntime.ts');
}

/**
 * An image starts without the multiplayer runtime when no shared game waits for
 * it. Asked for here as well, so that a damaged image is refused at start and
 * not when somebody joins. Sources loaded through tsx take many seconds, longer
 * than a joining player waits, so `npm run dev` loads the runtime at start.
 */
function loadSoloStart() {
  prebuiltServerRuntimeFile('multiplayerRuntime');
  return requirePrebuiltServerRuntime('soloStart');
}

/**
 * The Host/Origin/Sec-Fetch-Site rule has one owner,
 * packages/server/src/lib/api/sameHostGuard.ts; this only loads it.
 */
function loadSameHostGuard() {
  const prebuilt = requirePrebuiltServerRuntime('sameHostGuard');
  if (prebuilt) return prebuilt;
  loadTypeScript();
  return require('./packages/server/src/lib/api/sameHostGuard.ts');
}

// Only desktop sets this folder. The reader accepts current manifest entries
// and checks the bytes before serving them, even across a pack upgrade.
let modelReader;
async function serveDesktopModel(req, res, pathname) {
  const folder = process.env.MEKSTATION_MODEL_DIR;
  if (
    !folder ||
    !isStandaloneRuntime ||
    !/^\/miniature(s|-mounts)\//.test(pathname) ||
    !['GET', 'HEAD'].includes(req.method)
  )
    return false;
  modelReader ??= require(path.join(appDir, 'desktop-models.cjs')).modelReader(
    path.join(appDir, 'public'),
    folder,
  );
  const data = await (await modelReader)(pathname);
  if (!data) return false;
  res.writeHead(200, {
    'Content-Type': pathname.endsWith('.webp')
      ? 'image/webp'
      : pathname.endsWith('.glb')
        ? 'model/gltf-binary'
        : 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
  return true;
}

const VERSIONED_MINIATURE_PATH =
  /^\/miniature(?:s|-mounts)\/[^/]+\.(?:glb|webp|bin)$/;
const MINIATURE_VERSION_PARAM = /^[0-9a-f]{16}$/;
const IMMUTABLE_MINIATURE_CACHE = 'public, max-age=31536000, immutable';

function applyImmutableMiniatureCache(req, res, parsedUrl) {
  if (
    process.env.MEKSTATION_MODEL_DIR ||
    !['GET', 'HEAD'].includes(req.method) ||
    !VERSIONED_MINIATURE_PATH.test(parsedUrl.pathname)
  )
    return;
  const version = Array.isArray(parsedUrl.query?.v)
    ? parsedUrl.query.v[0]
    : parsedUrl.query?.v;
  if (typeof version !== 'string' || !MINIATURE_VERSION_PARAM.test(version))
    return;
  const originalWriteHead = res.writeHead.bind(res);
  res.writeHead = function writeHeadWithMiniatureCache(
    statusCode,
    statusMessage,
    headers,
  ) {
    if (statusCode === 200) {
      const headerObj =
        typeof statusMessage === 'object' && statusMessage !== null
          ? statusMessage
          : headers;
      if (headerObj && !Array.isArray(headerObj)) {
        for (const key of Object.keys(headerObj)) {
          if (key.toLowerCase() === 'cache-control') delete headerObj[key];
        }
        headerObj['Cache-Control'] = IMMUTABLE_MINIATURE_CACHE;
      } else {
        res.setHeader('Cache-Control', IMMUTABLE_MINIATURE_CACHE);
      }
    }
    return originalWriteHead(statusCode, statusMessage, headers);
  };
}

/** Answer a request the shared server did not: desktop assets, dev's manifest, then Next. */
async function handleRequest(req, res, parsedUrl) {
  if (await serveDesktopModel(req, res, parsedUrl.pathname)) return;
  if (
    serveDevClientMiddlewareManifest({
      dev,
      method: req.method,
      pathname: parsedUrl.pathname,
      response: res,
      rootDir: appDir,
    })
  ) {
    return;
  }
  applyImmutableMiniatureCache(req, res, parsedUrl);
  await handle(req, res);
}

// The one upgrade path we pass through to Next.js instead of destroying: the
// hot-reload endpoint in dev. PT-005: without this, every browser-loaded page
// in `npm run dev` logged a critical WebSocket connection failure, which broke
// the e2e baseline gate `app-routes.spec.ts:4` ("homepage loads without
// errors"). Keep this tight — the shared server destroys anything not taken
// here, so a hostile path can't open a long-lived socket on this port.
const NEXT_HMR_PATH = '/_next/hmr';
let nextUpgradeHandler = null;

/** Hand the hot-reload upgrade to Next.js. Returns whether it took it. */
function handleUpgrade(req, socket, head, parsedUrl) {
  if (!dev || !nextUpgradeHandler || parsedUrl.pathname !== NEXT_HMR_PATH) {
    return false;
  }
  try {
    const ret = nextUpgradeHandler(req, socket, head);
    if (ret && typeof ret.catch === 'function') {
      ret.catch((err) => {
        console.error('[next-upgrade] handler error', err);
        try {
          socket.destroy();
        } catch {
          /* socket already closed */
        }
      });
    }
  } catch (err) {
    console.error('[next-upgrade] sync error', err);
    socket.destroy();
  }
  return true;
}

app
  .prepare()
  .then(() => {
    nextUpgradeHandler = app.getUpgradeHandler();
    return startMultiplayerHttpServer({
      hostname,
      port,
      packaged: isStandaloneRuntime,
      loadSameHostGuard,
      loadServerRuntime,
      ...(isStandaloneRuntime ? { loadSoloStart } : {}),
      handleRequest,
      handleUpgrade,
    });
  })
  .then(() => {
    starting = false;
  })
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Failed to prepare Next.js app', err);
    process.exit(1);
  });
