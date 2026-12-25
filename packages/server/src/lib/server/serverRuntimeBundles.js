// The one owner of the TypeScript entry points server.js loads and of where
// hydration writes each one prebuilt into the standalone image. Compiling them
// through tsx at start took 23 s for about 1,100 modules idle, 58 s under CPU
// load, and more than the 120 s readiness window under heavier load, so an
// image has the bundles only. Plain CommonJS so server.js can
// require it from the standalone image, which ships this file as it is.

const SERVER_RUNTIME_BUNDLE_DIR = 'server-runtime';

// The same-host guard must load even when the multiplayer runtime cannot
// (server.js treats only the guard as fatal). The solo start is apart so that
// the server can start without the multiplayer runtime, about 11 MB of code.
const SERVER_RUNTIME_BUNDLES = Object.freeze({
  sameHostGuard: Object.freeze({
    entry: 'packages/server/src/lib/api/sameHostGuard.ts',
    output: 'same-host-guard.cjs',
  }),
  soloStart: Object.freeze({
    entry: 'packages/server/src/lib/server/soloStart.ts',
    output: 'solo-start.cjs',
  }),
  multiplayerRuntime: Object.freeze({
    entry: 'packages/server/src/lib/server/customServerRuntime.ts',
    output: 'multiplayer-runtime.cjs',
    // A file of its own: Node keeps an inline map this large in memory from
    // the start, and reads a separate one only to print a stack trace.
    map: 'multiplayer-runtime.cjs.map',
  }),
});

module.exports = {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
};
