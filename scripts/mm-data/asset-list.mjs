/**
 * The one owner of the required mm-data asset list: expands the patterns in
 * config/mm-data-assets.json into paths under public/record-sheets/.
 * Used by check-assets.mjs (postinstall), validate-assets.ts and
 * fetch-assets.ts. Plain JavaScript so the postinstall check runs without tsx.
 */

import fs from 'node:fs';
import path from 'node:path';

import { expandPattern } from '../../src/services/assets/mmDataPatterns.cjs';

export { expandPattern };

/**
 * @param {{ patterns: Record<string, string[]> }} config
 * @returns {string[]} paths relative to public/record-sheets/
 */
export function getExpectedAssets(config) {
  const paths = [];
  for (const [dir, patterns] of Object.entries(config.patterns)) {
    for (const pattern of patterns) {
      for (const file of expandPattern(pattern)) {
        paths.push(`${dir}/${file}`);
      }
    }
  }
  return paths;
}

/**
 * @param {string[]} expectedAssets
 * @param {string} outputDir
 * @returns {string[]} the expected paths that are not on disk
 */
export function findMissingAssets(expectedAssets, outputDir) {
  return expectedAssets.filter(
    (assetPath) => !fs.existsSync(path.join(outputDir, assetPath)),
  );
}

/**
 * The mm-data version fetch-assets stamped into public/record-sheets, or null
 * when the stamp is absent or unreadable.
 * @param {string} outputDir
 * @returns {string | null}
 */
export function readManifestVersion(outputDir) {
  const manifestPath = path.join(outputDir, 'mm-data-version.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf-8')).version || null;
  } catch {
    return null;
  }
}

/**
 * Warning lines when the on-disk stamp names a different mm-data version than
 * the config requires; empty when they agree or there is no stamp.
 * @param {string} configVersion
 * @param {string | null} manifestVersion
 * @returns {string[]}
 */
export function versionMismatchWarning(configVersion, manifestVersion) {
  if (!manifestVersion || manifestVersion === configVersion) return [];
  return [
    '⚠ Warning: Version mismatch between config and manifest',
    `  Config expects ${configVersion}, manifest has ${manifestVersion}`,
    '  Run "npm run fetch:assets:force" to update assets',
  ];
}
