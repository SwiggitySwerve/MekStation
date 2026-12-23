import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import {
  MATCH_DB_FILE,
  MATCHES_DIR,
  prepareMatchStorage,
  RESCUED_MATCHES_DIR,
} from '../main.matchStorage';

jest.mock('fs/promises', () => ({
  __esModule: true,
  ...jest.requireActual<typeof fsPromises>('fs/promises'),
}));

let root: string;
let rescued: string;
let installed: string;
let target: string;

function save(dir: string, files: Record<string, string>): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const [suffix, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, MATCH_DB_FILE + suffix), text);
  }
}

/** Every match file in a folder, by suffix. */
function saved(dir: string): Record<string, string> {
  return Object.fromEntries(
    fs
      .readdirSync(dir)
      .filter((name) => name.startsWith(MATCH_DB_FILE))
      .map((name) => [
        name.replace(MATCH_DB_FILE, ''),
        fs.readFileSync(path.join(dir, name), 'utf8'),
      ]),
  );
}

const prepare = () => prepareMatchStorage(root, installed);
const adopt = async () => (await prepare()).databasePath;
const OLD = { '': 'old', '-wal': 'old wal', '-shm': 'old shm' };

describe('adopting matches saved by earlier versions', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'adopt-matches-'));
    rescued = path.join(root, RESCUED_MATCHES_DIR);
    installed = path.join(root, 'install');
    target = path.join(root, MATCHES_DIR, MATCH_DB_FILE);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('uses the new location when nothing was saved before', async () => {
    await expect(adopt()).resolves.toBe(target);
    expect(saved(path.dirname(target))).toEqual({});
  });

  it('copies the database with -wal and -shm, keeps the source, and is repeatable', async () => {
    save(installed, OLD);
    await expect(adopt()).resolves.toBe(target);
    expect(saved(path.dirname(target))).toEqual(OLD);
    expect(saved(installed)).toEqual(OLD);

    fs.writeFileSync(target, 'played since');
    await expect(adopt()).resolves.toBe(target);
    expect(fs.readFileSync(target, 'utf8')).toBe('played since');
  });

  it('prefers the copy the installer rescued', async () => {
    save(rescued, { '': 'rescued' });
    save(installed, OLD);
    await adopt();
    expect(saved(path.dirname(target))).toEqual({ '': 'rescued' });
  });

  it('never touches an existing database', async () => {
    save(installed, OLD);
    save(path.dirname(target), { '': 'current', '-wal': 'current wal' });
    await expect(adopt()).resolves.toBe(target);
    expect(saved(path.dirname(target))).toEqual({
      '': 'current',
      '-wal': 'current wal',
    });
  });

  it('drops leftover sidecars that would corrupt the adopted database', async () => {
    save(installed, { '': 'old' });
    save(path.dirname(target), { '-wal': 'stale' });
    await adopt();
    expect(saved(path.dirname(target))).toEqual({ '': 'old' });
  });

  it.each([
    ['copyFile', MATCH_DB_FILE],
    ['rename', MATCH_DB_FILE],
    ['rename', `${MATCH_DB_FILE}-wal`],
  ] as const)(
    'keeps using the old database when %s of %s fails, then adopts it next time',
    async (operation, file) => {
      save(installed, OLD);
      const real: (from: fs.PathLike, to: fs.PathLike) => Promise<void> =
        fsPromises[operation];
      const failing = jest
        .spyOn(fsPromises, operation)
        .mockImplementation(
          async (from: fs.PathLike, to: fs.PathLike, _mode?: number) => {
            const name = path.basename(String(from)).replace('.tmp', '');
            if (name === file) throw new Error('disk full');
            return real(from, to);
          },
        );
      await expect(adopt()).resolves.toBe(path.join(installed, MATCH_DB_FILE));
      expect(fs.existsSync(target)).toBe(false);
      expect(saved(installed)).toEqual(OLD);

      failing.mockRestore();
      await expect(adopt()).resolves.toBe(target);
      expect(saved(path.dirname(target))).toEqual(OLD);
    },
  );

  it('does not adopt a copy that could not be flushed to disk', async () => {
    save(installed, OLD);
    const real = fsPromises.open;
    jest.spyOn(fsPromises, 'open').mockImplementation(async (...args) => {
      const handle = await real(...args);
      jest.spyOn(handle, 'sync').mockRejectedValue(new Error('I/O error'));
      return handle;
    });
    await expect(adopt()).resolves.toBe(path.join(installed, MATCH_DB_FILE));
    expect(saved(path.dirname(target))).toEqual({});
  });

  it('rejects a copy taken while the old database was changing', async () => {
    save(installed, OLD);
    const real = fsPromises.copyFile;
    jest.spyOn(fsPromises, 'copyFile').mockImplementation(async (from, to) => {
      await real(from, to);
      fs.appendFileSync(path.join(installed, `${MATCH_DB_FILE}-wal`), '+');
    });
    await expect(adopt()).resolves.toBe(path.join(installed, MATCH_DB_FILE));
    expect(saved(path.dirname(target))).toEqual({});
  });

  it('reports matches it did not adopt once, and never merges them', async () => {
    save(path.dirname(target), { '': 'current' });
    save(rescued, OLD);
    await expect(prepare()).resolves.toEqual({
      databasePath: target,
      olderMatches: [rescued],
    });
    await expect(prepare()).resolves.toEqual({
      databasePath: target,
      olderMatches: [],
    });
    expect(saved(path.dirname(target))).toEqual({ '': 'current' });
    expect(saved(rescued)).toEqual(OLD);
  });

  it('reports an earlier rescued copy beside the adopted one', async () => {
    save(rescued, { '': 'mine' });
    save(`${rescued}-1`, { '': 'everyone' });
    fs.mkdirSync(`${rescued}.partial`);
    await expect(prepare()).resolves.toEqual({
      databasePath: target,
      olderMatches: [`${rescued}-1`],
    });
    expect(saved(path.dirname(target))).toEqual({ '': 'mine' });
  });

  it('stays quiet about adopted matches after the installer renames them', async () => {
    save(rescued, OLD);
    await expect(prepare()).resolves.toMatchObject({ olderMatches: [] });
    fs.renameSync(rescued, `${rescued}-1`);
    save(rescued, { '': 'from a later update' });
    await expect(prepare()).resolves.toMatchObject({ olderMatches: [rescued] });
  });

  it('starts even when it cannot record what it reported', async () => {
    save(path.dirname(target), { '': 'current' });
    save(rescued, OLD);
    jest.spyOn(fsPromises, 'writeFile').mockRejectedValue(new Error('full'));
    await expect(prepare()).resolves.toEqual({
      databasePath: target,
      olderMatches: [rescued],
    });
  });

  it('reads the folder the Windows installer writes', () => {
    const script = fs.readFileSync(
      path.join(__dirname, '../../installer/preserve-matches.nsh'),
      'utf8',
    );
    expect(script).toContain(
      `"$APPDATA\\\${APP_PACKAGE_NAME}\\${RESCUED_MATCHES_DIR}"`,
    );
    expect(script).toContain(`$matchesSource\\${MATCH_DB_FILE}*`);
  });
});
