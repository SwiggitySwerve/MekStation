/** @spec openspec/specs/record-sheet-export/spec.md */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import assetConfig from '../../../../config/mm-data-assets.json';
import { installedArtwork } from './recordSheetAssets';

it('distinguishes the checked-in stamp from optional artwork without hiding partial installs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'record-sheet-art-'));
  const stamp = path.join(directory, 'mm-data-version.json');
  try {
    expect(installedArtwork(directory)).toBeUndefined();
    fs.writeFileSync(stamp, JSON.stringify({ version: assetConfig.version }));
    expect(installedArtwork(directory)).toBeUndefined();

    // Once installation has started, missing files must still fail real reads.
    fs.mkdirSync(path.join(directory, assetConfig.directories[0]));
    expect(installedArtwork(directory)).toBe(directory);
    fs.writeFileSync(stamp, JSON.stringify({ version: 'stale' }));
    expect(installedArtwork(directory)).toBeUndefined();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
