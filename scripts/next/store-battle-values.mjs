import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { bundleServerRuntime } from './server-runtime-bundle.mjs';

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
    const { files } = await bundleServerRuntime(root, work, {
      bundles: {
        battleValues: {
          entry: 'packages/server/src/services/units/storeBattleValues.ts',
          output: 'store-battle-values.cjs',
        },
      },
    });
    await promisify(execFile)(process.execPath, [...files, imageDir], {
      cwd: root,
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
