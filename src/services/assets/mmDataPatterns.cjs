// Used by both the browser and the Node postinstall check without a TypeScript loader.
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

exports.expandPattern = expandPattern;
