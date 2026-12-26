/**
 * Every GET of a stored-log route that refuses logs above the requester's
 * reader maximum (`/api/matches/:id`, `/api/replay-library/:source/:gameId`)
 * must send that maximum through the shared constant. A literal
 * `replayFidelityReaderMax=<n>` keeps passing until the maximum moves, and
 * then silently asks for the old version.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';

import { REPLAY_FIDELITY_READER_MAX_QUERY as E2E_READER_MAX_QUERY } from '../../e2e/helpers/replayFidelity';
import { locateAll } from '../lib/package-roots.cjs';

const ROOT = path.resolve(__dirname, '../..');
const SCANNED_DIRS = [...locateAll(ROOT, 'src'), 'e2e', 'scripts'];
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
/** Asks two servers the same raw requests and compares their answers. */
const SERVER_COMPARISON = /^scripts\/server\/compare-servers/;
const JEST_TEST_FILE = /(^|\/)__tests__\/|\.test\.[cm]?[jt]sx?$/;
const CONSTANT_USE = '${REPLAY_FIDELITY_READER_MAX_QUERY}';
const LITERAL_QUERY = /replayFidelityReaderMax=\d/;
/** A template URL for a gated route: the id segment ends the path. */
const GATED_ROUTE_URL =
  /`\/api\/(?:matches|replay-library\/(?:\$\{[^}]+\}|[a-z]+))\/\$\{[^}]+\}(?=[`?])[^`]*`/g;
/** A delete reads no log, so the route asks it for no maximum. */
const DELETE_AFTER = /^\s*,\s*\{\s*method: 'DELETE'/;
/** Response matchers and route mocks compare a path; they send nothing. */
const PATH_MATCHER_BEFORE = /(?:endsWith|includes|startsWith)\(\s*$|===\s*$/;

function codeFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && CODE_FILE.test(entry.name))
    .map((entry) =>
      path
        .relative(ROOT, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join('/'),
    )
    .filter(
      (file) =>
        !file.includes('/node_modules/') &&
        !JEST_TEST_FILE.test(file) &&
        !SERVER_COMPARISON.test(file),
    );
}

const files = SCANNED_DIRS.flatMap(codeFiles).map((file) => ({
  file,
  text: readFileSync(path.join(ROOT, file), 'utf8'),
}));

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

describe('stored-log reader maximum callers', () => {
  it('the E2E mirror equals the app constant', () => {
    expect(E2E_READER_MAX_QUERY).toBe(REPLAY_FIDELITY_READER_MAX_QUERY);
  });

  it('no caller spells the reader maximum as a literal', () => {
    const literals = files.flatMap(({ file, text }) =>
      text
        .split('\n')
        .flatMap((line, index) =>
          LITERAL_QUERY.test(line) ? [`${file}:${index + 1}`] : [],
        ),
    );
    expect(literals).toEqual([]);
  });

  it('every gated-route GET sends the shared constant', () => {
    const requests = files.flatMap(({ file, text }) =>
      [...text.matchAll(GATED_ROUTE_URL)]
        .filter(
          (match) =>
            !PATH_MATCHER_BEFORE.test(
              text.slice(Math.max(0, match.index - 40), match.index),
            ) && !DELETE_AFTER.test(text.slice(match.index + match[0].length)),
        )
        .map((match) => ({
          at: `${file}:${lineOf(text, match.index)}`,
          sendsConstant: match[0].includes(CONSTANT_USE),
        })),
    );
    // The four app readers and the E2E seed-reproducibility reader.
    expect(requests.length).toBeGreaterThanOrEqual(5);
    expect(requests.filter((request) => !request.sendsConstant)).toEqual([]);
  });
});
