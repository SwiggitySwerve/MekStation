'use strict';
/**
 * Blanks the comments that `commentRanges` (source-scanner.ts) found. It stands
 * apart from the scanner because it needs no TypeScript: a gate that has the
 * ranges stored does not load the parser. It is a CommonJS file because ES
 * modules, tsx and Jest all load it.
 */

/**
 * `source` without the text in `ranges`, sorted [start, end) pairs. Newlines
 * stay, so line numbers do too.
 *
 * @param {string} source
 * @param {readonly (readonly [number, number])[]} ranges
 * @returns {string}
 */
function blankRanges(source, ranges) {
  let out = '';
  let from = 0;
  for (const [start, end] of ranges) {
    out += source.slice(from, start);
    out += source.slice(start, end).replace(/[^\n]/g, '');
    from = end;
  }
  return out + source.slice(from);
}

module.exports = { blankRanges };
