#!/usr/bin/env node
/**
 * Prepare the Next.js standalone server that electron-builder packs.
 *
 * The packed app runs the server with Electron's own Node
 * (ELECTRON_RUN_AS_NODE). better-sqlite3 ships one binary that plain Node and
 * Electron both load, so nothing is compiled here: hydrate the root
 * `.next/standalone`, which leaves only this platform's binary, and prove that
 * Electron opens a database with it. electron-builder packs that directory.
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

/** Open an in-memory database with the server's own better-sqlite3 under Electron. */
function verifyElectronNativeRuntime(electronBinaryPath, directory) {
  execFileSync(
    electronBinaryPath,
    [
      '-e',
      [
        "const Database = require('better-sqlite3');",
        "const db = new Database(':memory:');",
        "const row = db.prepare('select 1 as x').get();",
        "if (row.x !== 1) throw new Error('Unexpected sqlite result');",
        'db.close();',
        "console.log('[rebuild-next-standalone] better-sqlite3 runtime check: OK');",
      ].join(' '),
    ],
    {
      cwd: directory,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'inherit',
    },
  );
}

async function main() {
  const rootDir = path.join(__dirname, '..', '..');
  const nextStandaloneDir = path.join(rootDir, '.next', 'standalone');

  if (!fs.existsSync(nextStandaloneDir)) {
    console.error(
      `[rebuild-next-standalone] Missing Next standalone output at: ${nextStandaloneDir}\n` +
        `Run 'npm run build' in the repo root first (Next output: standalone).`,
    );
    process.exit(1);
  }

  const hydrateStarted = Date.now();
  execFileSync(
    process.execPath,
    [
      path.join(
        rootDir,
        'scripts',
        'next',
        'hydrate-next-standalone-multiplayer-server.mjs',
      ),
    ],
    {
      cwd: rootDir,
      stdio: 'inherit',
    },
  );
  console.log(
    `[rebuild-next-standalone] Standalone hydration: ${Date.now() - hydrateStarted} ms`,
  );

  // Bundle the shared pack reader for Electron and its embedded Node server.
  const models = path.join(nextStandaloneDir, 'desktop-models.cjs');
  await require('esbuild').build({
    absWorkingDir: rootDir,
    entryPoints: ['scripts/miniatures/desktopWorker.ts'],
    tsconfig: 'tsconfig.json',
    platform: 'node',
    bundle: true,
    outfile: models,
  });
  await require(models).prepareIndex(nextStandaloneDir);
  verifyElectronNativeRuntime(require('electron'), nextStandaloneDir);

  console.log('[rebuild-next-standalone] Done');
}

main().catch((err) => {
  const message = err && err.message ? err.message : String(err);
  console.error(`[rebuild-next-standalone] Failed: ${message}`);
  process.exit(1);
});
