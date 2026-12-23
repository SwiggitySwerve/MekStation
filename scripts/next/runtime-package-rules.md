# Standalone multiplayer runtime packages

The hydration script owns additions to Next's standalone image. Next owns its
framework deployment. The custom `server.js` also loads the repository's
TypeScript server modules. In a standalone image it loads them from two
CommonJS bundles that hydration writes to `server-runtime/`; the entries and
file names come from `packages/play/src/lib/server/serverRuntimeBundles.js`. Without those
bundles, as under `npm run dev`, it compiles the same sources at start through
`tsx/cjs`. The bundles keep every package external, so the server's CommonJS
package requirements come from this package discovery either way and must not
depend on which import conditions Next's application bundler traced.

`runtime-packages.mjs` analyzes the actual server entry with esbuild without
executing it. Only emitted external imports seed package discovery, so type-only
imports and local TypeScript modules are not mistaken for npm packages. Existing
runtime loaders also seed discovery. Follow installed dependencies, installed
optional dependencies, and peers from each package's location, searching only
inside the checkout and rejecting linked packages; missing required packages
fail. Preserve nested versions and complete package contents, including
conditional CommonJS entries and native binaries. Copy parents before children.

Package source preflight resolves every descendant, including manifests and
links, against the real checkout boundary before reading manifests or writing
output. Escaping entries and directory cycles fail; repeated validated targets
are visited once per hydration pass. Both runtime closure and external package
sources use this preflight, including the copied runtime loader scope.

All source, identity and destination preflights still finish before image writes.
The hydration owner removes each validated destination before calling
`copy-directory.mjs`. Physical trees copy every file with at most eight I/O
workers into the fresh target, preserving file permissions. Directories use
default creation permissions (0777 masked by the caller's umask), matching
Node 22's no-filter `fs.cpSync` path rather than preserving source directory
modes. The copier waits for all in-flight work before returning a failure.
Trees containing links or special entries use the original `fs.cpSync` behavior.

The hydration owner preflights every destination and source/target identity
before writing anything, using its existing symlink/junction protections. Resolve
the server's CommonJS entry requests after copying and reject ancestor checkout
fallback. The isolated fixture test proves that an incomplete ESM trace is
repaired without relying on the checkout's node_modules.

Next preserves Turbopack's external-package links: absolute checkout targets on
Windows and relative targets into the standalone package tree on Linux. Map a
standalone target to its exact installed counterpart; refuse outside-checkout
targets, noncanonical sources and linked installed packages. The traced and
installed package names and string versions must match. Preflight the
canonical installed package sources and physical parent paths,
then replace those links with complete package directories. A native CommonJS
package without conditional exports can instead forward its entry to the exact
canonical package already copied by the runtime closure, matched by realpath
regardless of Windows cwd casing. A native external without that canonical
closure package is refused. This keeps one native
binding for Node and Electron's isolated ABI rebuild. Packages with ESM or
conditional exports retain complete contents. An isolated image must resolve
both the generated alias and its dependencies inside the image.

Full-copied aliases are a second module instance of any package also in the
server closure (today yjs, zod, uuid, ws, js-sha256, y-indexeddb, y-webrtc).
Do not rely on `instanceof` or module-level state of these packages across the
boundary between Next and the server's own module graph; extend forwarding to
CommonJS-resolvable closure packages before adding such a dependency.
Forwarding non-native closure packages is follow-up work for PR C or later.

Do not replace this discovery with a hand-maintained package list or change the
server's imports to accommodate a bundler. One exception: hydration may prebuild
the server's TypeScript entries into bundles, provided packages stay external
and `server.js` keeps the literal source requires that discovery follows. The
exception holds only while three checks stand. (a) Hydration fails when a bundle
imports a package that discovery did not find. (b) A standalone server that
falls back to `tsx` because a bundle is missing logs a warning, and the
packaged-socket validator (`scripts/server/validate-multiplayer-packaged-socket.mjs`)
fails when a bundle is missing. (c) Hydration fails when a module in the
bundles' own graph (their esbuild metafile inputs) uses a construct that
resolves from `server-runtime/` once bundled: a non-literal `require` or
`import()`, `require?.()`, `module.require` or `module` as a value,
`process.mainModule`, `require.resolve`, `require` as a value, `__dirname` or
`__filename` (`server-runtime-graph-guard.mjs`, whose
allowlist takes only reviewed entries with a reason and refuses a stale one).
`process.mainModule` covers a `.mainModule` or `['mainModule']` member access
and a `mainModule` key, named, quoted or a constant computed key, taken by
destructuring (`const { mainModule } = process`), destructuring assignment
(`({ mainModule: m } = process)`), `import { mainModule }` or
`export { mainModule } from`. It goes by the name, whatever the source; a
non-constant key (`process[k]`, `{ [k]: m }`) is not refused. Type-only code,
including body-less signatures and `import type`, is ignored.
Without all three checks there is no exception. Keep
the frozen built-server A1 and combined 34-row proofs unchanged; both must pass
for packaging changes.
