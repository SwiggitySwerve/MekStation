import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { bundleServerRuntime } from './server-runtime-bundle.mjs';

/** Bundles the calculator into `work`; returns its file. */
async function bundleCalculator(root, work) {
  const { files } = await bundleServerRuntime(root, work, {
    bundles: {
      battleValues: {
        entry: 'packages/server/src/services/units/storeBattleValues.ts',
        output: 'store-battle-values.cjs',
      },
    },
  });
  return files[0];
}

/** Runs the calculator, which writes battle-values.json into `dir`. */
const calculate = (root, calculator, dir) =>
  promisify(execFile)(process.execPath, [calculator, dir], { cwd: root });

/**
 * Writes the Battle Value of every catalog unit into the image. The server's
 * own calculator works them out in a second process, beside the file copying.
 * @param {string} root the checkout
 * @param {string} imageDir the standalone image
 */
export async function storeBattleValues(root, imageDir) {
  // Beside the image, not in it: its packages are the checkout's.
  const work = path.join(root, '.next', 'battle-values');
  try {
    await calculate(root, await bundleCalculator(root, work), imageDir);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * The file with the Battle Values for a server that runs from the checkout.
 * It is calculated once for each state of the calculator and the catalog, so
 * a later start with neither changed finds it ready.
 * @param {string} root the checkout
 * @param {string} catalogFingerprint changes with any file of public/data
 * @returns {Promise<string>}
 */
export async function keepBattleValues(root, catalogFingerprint) {
  const kept = path.join(root, 'node_modules', '.cache', 'battle-values');
  fs.mkdirSync(kept, { recursive: true });
  const work = fs.mkdtempSync(path.join(kept, 'work-'));
  try {
    const calculator = await bundleCalculator(root, work);
    const key = createHash('sha256')
      .update(fs.readFileSync(calculator))
      .update(catalogFingerprint)
      .digest('hex');
    const file = path.join(kept, `${key}.json`);
    if (!fs.existsSync(file)) {
      await calculate(root, calculator, work);
      // Renamed when complete, so an interrupted run leaves no half file.
      fs.renameSync(path.join(work, 'battle-values.json'), file);
    }
    return file;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
