/**
 * The one owner of the required mm-data asset list: expands the patterns in
 * config/mm-data-assets.json into paths under public/record-sheets/.
 * Used by check-assets.js (postinstall), validate-assets.ts and fetch-assets.ts.
 * Plain CommonJS so the postinstall check runs without tsx.
 */

const fs = require('fs');
const path = require('path');

/**
 * Expand pattern like "Armor_CT_{1-51}_Humanoid.svg" to actual file names.
 * @param {string} pattern
 * @returns {string[]}
 */
function expandPattern(pattern) {
  // Handle range patterns: {1-51}
  const rangeMatch = pattern.match(/\{(\d+)-(\d+)\}/);
  if (rangeMatch) {
    const [full, startStr, endStr] = rangeMatch;
    const start = parseInt(startStr, 10);
    const end = parseInt(endStr, 10);
    const results = [];
    for (let i = start; i <= end; i++) {
      results.push(pattern.replace(full, String(i)));
    }
    return results.flatMap(expandPattern);
  }

  // Handle list patterns: {CT,HD,LA}
  const listMatch = pattern.match(/\{([^}]+)\}/);
  if (listMatch) {
    const [full, items] = listMatch;
    return items
      .split(',')
      .flatMap((/** @type {string} */ item) =>
        expandPattern(pattern.replace(full, item.trim())),
      );
  }

  return [pattern];
}

/**
 * @param {{ patterns: Record<string, string[]> }} config
 * @returns {string[]} paths relative to public/record-sheets/
 */
function getExpectedAssets(config) {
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
function findMissingAssets(expectedAssets, outputDir) {
  return expectedAssets.filter(
    (assetPath) => !fs.existsSync(path.join(outputDir, assetPath)),
  );
}

module.exports = { expandPattern, getExpectedAssets, findMissingAssets };
