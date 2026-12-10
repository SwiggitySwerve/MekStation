#!/usr/bin/env node
// Runs a lockfile-pinned OpenSpec CLI from tools/openspec without npm or the
// registry: `node tools/openspec/run.mjs <version> <openspec args...>`.
// `npx --yes` resolved the CLI's transitive dependencies live on every run, so
// one bad publish turned every PR red (run 48529650026, 2026-12-10).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const toolDir = path.dirname(fileURLToPath(import.meta.url));

/** Absolute bin path of the pinned CLI, or null when tools/openspec is not installed. */
export function openspecBin(version) {
  const packageDir = path.join(toolDir, 'node_modules', `openspec-${version}`);
  const manifestFile = path.join(packageDir, 'package.json');
  if (!existsSync(manifestFile)) return null;
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  if (manifest.name !== '@fission-ai/openspec' || manifest.version !== version)
    return null;
  return path.join(packageDir, manifest.bin.openspec);
}

export const installHint =
  'Run `npm ci --prefix tools/openspec` (lockfile-pinned, cached in CI).';

// Node resolves links for the main module but argv[1] keeps the typed path, so
// compare real paths: a plain === made a junctioned run exit 0 doing nothing.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const [version, ...args] = process.argv.slice(2);
  const bin = version ? openspecBin(version) : null;
  if (!bin) {
    console.error(
      `OpenSpec CLI ${version ?? '<version>'} is not installed under tools/openspec. ${installHint}`,
    );
    process.exit(1);
  }
  const result = spawnSync(process.execPath, [bin, ...args], {
    stdio: 'inherit',
    env: { OPENSPEC_TELEMETRY: '0', ...process.env },
  });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
