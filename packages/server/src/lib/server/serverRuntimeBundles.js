// The one owner of the TypeScript entry points server.js loads and of where
// hydration writes each one prebuilt into the standalone image. A standalone
// server that compiled them through tsx at start spent 23 s on about 1,100
// modules idle, 58 s under CPU load, and missed the 120 s readiness window
// under heavier load (W1.2-mpbootfirst). Plain CommonJS so server.js can
// require it from the standalone bundle, which copies src/ verbatim.

const SERVER_RUNTIME_BUNDLE_DIR = 'server-runtime';

// Two bundles, not one: the same-host guard must load even when the
// multiplayer runtime cannot (server.js treats only the guard as fatal).
const SERVER_RUNTIME_BUNDLES = Object.freeze({
  sameHostGuard: Object.freeze({
    entry: 'packages/server/src/lib/api/sameHostGuard.ts',
    output: 'same-host-guard.cjs',
  }),
  multiplayerRuntime: Object.freeze({
    entry: 'packages/server/src/lib/server/customServerRuntime.ts',
    output: 'multiplayer-runtime.cjs',
  }),
});

module.exports = {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
};
