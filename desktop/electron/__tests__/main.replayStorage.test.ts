import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { REPLAYS_DIR } from '../../services/local/dataExport';
import { adoptOlderReplays } from '../main.replayStorage';

jest.mock('fs/promises', () => ({
  __esModule: true,
  ...jest.requireActual<typeof fsPromises>('fs/promises'),
}));

const INDEX = 'replay-index.json';

let root: string;
let userData: string;
let installed: string;
let rescued: string;

const entry = (id: string, note = 'old') => ({
  id,
  replaySource: 'quick',
  path: `quick/${id}.jsonl`,
  note,
});

function save(home: string, ids: readonly string[], note = 'old'): void {
  const folder = path.join(home, REPLAYS_DIR);
  fs.mkdirSync(path.join(folder, 'quick'), { recursive: true });
  for (const id of ids) {
    fs.writeFileSync(
      path.join(folder, 'quick', `${id}.jsonl`),
      `${id} ${note}`,
    );
  }
  fs.writeFileSync(
    path.join(folder, INDEX),
    JSON.stringify(ids.map((id) => entry(id, note))),
  );
}

const recording = (home: string, id: string) =>
  path.join(home, REPLAYS_DIR, 'quick', `${id}.jsonl`);
const listed = (): unknown =>
  JSON.parse(fs.readFileSync(path.join(userData, REPLAYS_DIR, INDEX), 'utf8'));
const adopt = () => adoptOlderReplays(userData, installed);

describe('adopting replays saved by earlier versions', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'adopt-replays-'));
    userData = path.join(root, 'userData');
    installed = path.join(root, 'install');
    rescued = path.join(userData, 'pre-update-matches');
    fs.mkdirSync(userData);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('writes nothing when no earlier version saved replays', async () => {
    await adopt();
    expect(fs.readdirSync(userData)).toEqual([]);
  });

  it.each([
    ['the install folder', () => installed],
    ['the copy the installer rescued', () => rescued],
    ['an earlier rescued copy', () => `${rescued}-2`],
  ])('copies replays and their entries from %s', async (_name, home) => {
    save(home(), ['one', 'two']);
    await adopt();
    expect(fs.readFileSync(recording(userData, 'one'), 'utf8')).toBe('one old');
    expect(listed()).toEqual([entry('one'), entry('two')]);
    expect(fs.readFileSync(recording(home(), 'one'), 'utf8')).toBe('one old');
  });

  it('adds to replays saved since, and never overwrites one', async () => {
    save(userData, ['both', 'mine'], 'new');
    save(rescued, ['both', 'older']);
    await adopt();
    expect(listed()).toEqual([
      entry('both', 'new'),
      entry('mine', 'new'),
      entry('older'),
    ]);
    expect(fs.readFileSync(recording(userData, 'both'), 'utf8')).toBe(
      'both new',
    );
    expect(fs.readFileSync(recording(rescued, 'both'), 'utf8')).toBe(
      'both old',
    );
  });

  it('does not bring back a replay the player deleted, also after the installer renames the copy', async () => {
    save(rescued, ['one', 'two']);
    await adopt();
    fs.rmSync(recording(userData, 'one'));
    fs.writeFileSync(
      path.join(userData, REPLAYS_DIR, INDEX),
      JSON.stringify([entry('two')]),
    );
    fs.renameSync(rescued, `${rescued}-1`);
    save(rescued, ['three']);
    await adopt();
    expect(fs.existsSync(recording(userData, 'one'))).toBe(false);
    expect(listed()).toEqual([entry('two'), entry('three')]);
  });

  it('copies a replay from a read-only install folder', async () => {
    save(installed, ['one']);
    fs.chmodSync(recording(installed, 'one'), 0o444);
    await adopt();
    expect(fs.readFileSync(recording(userData, 'one'), 'utf8')).toBe('one old');
  });

  it('leaves out a replay it could not copy correctly, and tries it again next time', async () => {
    save(rescued, ['one', 'two']);
    const real = fsPromises.writeFile;
    const failing = jest
      .spyOn(fsPromises, 'writeFile')
      .mockImplementation(async (file, data, options) =>
        real(file, String(file).includes('one') ? 'cut' : data, options),
      );
    await adopt();
    expect(fs.readdirSync(path.join(userData, REPLAYS_DIR, 'quick'))).toEqual([
      'two.jsonl',
    ]);
    expect(listed()).toEqual([entry('two')]);

    failing.mockRestore();
    await adopt();
    expect(fs.readFileSync(recording(userData, 'one'), 'utf8')).toBe('one old');
    expect(listed()).toEqual([entry('two'), entry('one')]);
  });

  it('copies replays whose index is unreadable, for the server to list from disk', async () => {
    save(rescued, ['one']);
    fs.writeFileSync(path.join(rescued, REPLAYS_DIR, INDEX), '{cut');
    await adopt();
    expect(fs.existsSync(recording(userData, 'one'))).toBe(true);
    expect(fs.existsSync(path.join(userData, REPLAYS_DIR, INDEX))).toBe(false);
  });

  it('lets the app start when the new folder cannot be written', async () => {
    save(rescued, ['one']);
    fs.writeFileSync(path.join(userData, REPLAYS_DIR), 'in the way');
    await expect(adopt()).resolves.toBeUndefined();
    expect(fs.existsSync(recording(rescued, 'one'))).toBe(true);
  });

  it('reads the folder the Windows installer writes', () => {
    const script = fs.readFileSync(
      path.join(__dirname, '../../installer/preserve-matches.nsh'),
      'utf8',
    );
    expect(script).toContain(`\\resources\\next-standalone\\${REPLAYS_DIR}"`);
    expect(script).toContain(
      'CopyFiles /SILENT "$replaysSource" "$matchesTarget.partial"',
    );
  });
});
