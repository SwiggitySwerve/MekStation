import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const SCRIPT = readFileSync(
  join(__dirname, '../docker/keep-replays.mjs'),
  'utf8',
);

let app: string;
const OLD = 'simulation-reports';
const LIBRARY = 'data/simulation-reports';

const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(app, file)), { recursive: true });
  writeFileSync(join(app, file), text);
};
const read = (file: string): string => readFileSync(join(app, file), 'utf8');
const entry = (id: string) => ({ id, path: `quick/${id}.jsonl` });
const index = (...ids: string[]) => JSON.stringify(ids.map(entry));
const listed = () =>
  (JSON.parse(read(`${LIBRARY}/replay-index.json`)) as { id: string }[]).map(
    ({ id }) => id,
  );

/** As `docker exec -i ... node --input-type=module -` runs it in /app. */
const run = () =>
  spawnSync(process.execPath, ['--input-type=module', '-'], {
    cwd: app,
    input: SCRIPT,
    encoding: 'utf8',
  });

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'keep-replays-'));
  mkdirSync(join(app, 'data'));
});
afterEach(() => rmSync(app, { recursive: true, force: true }));

it('copies the replays of an old container into the data volume, once', () => {
  write(`${OLD}/quick/a.jsonl`, 'old a');
  write(`${OLD}/quick/both.jsonl`, 'old both');
  write(`${OLD}/replay-index.json`, index('a', 'both', 'file-is-gone'));
  write(`${LIBRARY}/quick/both.jsonl`, 'kept both');
  write(`${LIBRARY}/quick/new.jsonl`, 'new');
  write(`${LIBRARY}/replay-index.json`, index('both', 'new'));

  expect(run().stdout).toContain('Copied 1 of 2 replays');
  expect(run().stdout).toContain('Copied 0 of 2 replays');

  expect(read(`${LIBRARY}/quick/a.jsonl`)).toBe('old a');
  expect(read(`${LIBRARY}/quick/both.jsonl`)).toBe('kept both');
  expect(listed()).toEqual(['both', 'new', 'a']);
  expect(read(`${OLD}/quick/a.jsonl`)).toBe('old a');
});

it('changes nothing in a container without replays', () => {
  expect(run().status).toBe(0);
  expect(existsSync(join(app, LIBRARY))).toBe(false);
});

it('stops before copying when an index cannot be read', () => {
  write(`${OLD}/quick/a.jsonl`, 'old a');
  write(`${OLD}/replay-index.json`, index('a'));
  write(`${LIBRARY}/replay-index.json`, '[{');

  expect(run().status).toBe(1);
  expect(read(`${LIBRARY}/replay-index.json`)).toBe('[{');
  expect(existsSync(join(app, `${LIBRARY}/quick/a.jsonl`))).toBe(false);
});
