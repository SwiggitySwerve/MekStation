/**
 * Prints the warnings a release puts above its generated notes: the text
 * between `release-notes:start` and `release-notes:end` comments in the
 * tag's files under docs/releases, named `<tag>.md` or `<tag>-<word>.md`.
 * Prints nothing for a tag without a file. Fails when a file marks no text or
 * leaves a mark open, so that a warning is not dropped without notice.
 * release.yml runs it in the checkout of the tag, so it imports Node only.
 *
 * Usage: node scripts/ci/release-notes-warnings.mjs <tag>
 */
import fs from 'node:fs';
import path from 'node:path';

const DIRECTORY = 'docs/releases';
const START = '<!-- release-notes:start -->';
const END = '<!-- release-notes:end -->';

/** The tag's files, in name order. A suffix of words only, so `-rc.1` is another tag. */
function filesFor(tag) {
  if (!fs.existsSync(DIRECTORY)) return [];
  return fs
    .readdirSync(DIRECTORY)
    .filter((name) => name.startsWith(tag) && name.endsWith('.md'))
    .filter((name) => /^(-[a-z]+)*$/.test(name.slice(tag.length, -3)))
    .sort()
    .map((name) => path.join(DIRECTORY, name));
}

/** The marked parts of one file, in order. */
function markedParts(file) {
  const [, ...opened] = fs.readFileSync(file, 'utf8').split(START);
  const parts = opened.map((rest) => {
    const end = rest.indexOf(END);
    if (end < 0) throw new Error(`${file}: ${START} is never closed`);
    return rest.slice(0, end).trim();
  });
  if (!parts.some(Boolean))
    throw new Error(`${file}: no text between ${START} and ${END}`);
  return parts;
}

const tag = process.argv[2];
if (!tag) throw new Error('usage: release-notes-warnings.mjs <tag>');
const parts = filesFor(tag).flatMap(markedParts);
if (parts.length > 0)
  process.stdout.write(
    `## Read before installing\n\n${parts.join('\n\n')}\n\n`,
  );
