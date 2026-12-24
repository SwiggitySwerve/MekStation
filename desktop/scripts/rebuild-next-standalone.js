#!/usr/bin/env node
/**
 * Prepare the Next.js standalone copy that electron-builder packs.
 *
 * The packed app runs the server with Electron's own Node
 * (ELECTRON_RUN_AS_NODE). better-sqlite3 ships one binary that plain Node and
 * Electron both load, so nothing is compiled here: hydrate the root
 * `.next/standalone`, which leaves only this platform's binary, copy it to
 * `desktop/.tmp/next-standalone-electron`, and prove that Electron opens a
 * database with it.
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

function resolveElectronStandaloneDir(desktopDir) {
  const override = process.env.MEKSTATION_ELECTRON_STANDALONE_DIR;
  if (override && override.trim().length > 0) {
    return path.isAbsolute(override)
      ? override
      : path.resolve(desktopDir, override);
  }

  return path.join(desktopDir, '.tmp', 'next-standalone-electron');
}

async function copyStandaloneForElectron(sourceDir, targetDir) {
  // The shared copier is ESM; this packaging entry remains CommonJS.
  const { copyDirectory } =
    await import('../../scripts/next/copy-directory.mjs');
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  await copyDirectory(sourceDir, targetDir);
}

/** Open an in-memory database with the copy's own better-sqlite3 under Electron. */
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
  const desktopDir = path.join(__dirname, '..');
  const rootDir = path.join(__dirname, '..', '..');
  const nextStandaloneDir = path.join(rootDir, '.next', 'standalone');
  const electronStandaloneDir = resolveElectronStandaloneDir(desktopDir);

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

  console.log(
    `[rebuild-next-standalone] Copying the standalone output for Electron\n` +
      `  source=${nextStandaloneDir}\n` +
      `  target=${electronStandaloneDir}`,
  );
  const copyStarted = Date.now();
  await copyStandaloneForElectron(nextStandaloneDir, electronStandaloneDir);
  console.log(
    `[rebuild-next-standalone] Electron image copy: ${Date.now() - copyStarted} ms`,
  );

  verifyElectronNativeRuntime(require('electron'), electronStandaloneDir);

  console.log('[rebuild-next-standalone] Done');
}

main().catch((err) => {
  const message = err && err.message ? err.message : String(err);
  console.error(`[rebuild-next-standalone] Failed: ${message}`);
  process.exit(1);
});
