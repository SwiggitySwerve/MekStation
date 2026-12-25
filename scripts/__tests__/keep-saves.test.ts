/**
 * A rebuild must never cost a player their saves. Every tree here is a
 * throwaway folder, and the databases in it are real SQLite files.
 */
import Database from 'better-sqlite3';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(__dirname, '..', '..');
const SET_ASIDE = path.join(
  repoRoot,
  'scripts/next/set-aside-previous-build.mjs',
);
const START = 'scripts/next/start-standalone.mjs';
const REPLAY = 'simulation-reports/pvp/match-1.jsonl';

let root: string;
let built: string;

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'mekstation-saves-')),
  );
  built = path.join(root, '.next/standalone');
  write(path.join(built, 'server.js'), '');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(file: string, contents: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function openSave(file: string): Database.Database {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  return db;
}

/** A save whose newest entry is only in the `-wal` file, as after a crash. */
function writeCrashedSave(file: string, pilot: string): void {
  const db = openSave(`${file}.live`);
  db.exec('CREATE TABLE pilots (name TEXT)');
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.prepare('INSERT INTO pilots VALUES (?)').run(pilot);
  for (const suffix of ['', '-wal', '-shm']) {
    fs.copyFileSync(`${file}.live${suffix}`, `${file}${suffix}`);
  }
  db.close();
  fs.rmSync(`${file}.live`);
}

function pilots(file: string): string[] {
  const db = new Database(file, { fileMustExist: true });
  try {
    return db.prepare('SELECT name FROM pilots').pluck().all() as string[];
  } finally {
    db.close();
  }
}

function build() {
  return spawnSync(process.execPath, [SET_ASIDE], {
    cwd: root,
    encoding: 'utf8',
  });
}

function datedFolders(tree = root): string[] {
  return fs
    .readdirSync(path.join(tree, 'data'))
    .filter((name) => name.startsWith('from-build-'))
    .map((name) => path.join(tree, 'data', name));
}

describe('a build after playing with npm start', () => {
  it('carries the saves and replays into the project folder and says so', () => {
    writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');
    write(path.join(built, REPLAY), 'replay');
    // Whatever else lies beside the database goes with it.
    write(path.join(built, 'data/campaign-backups/c1.json.gz'), 'backup');

    const result = build();

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(pilots(path.join(root, 'data/mekstation.db'))).toEqual(['Natasha']);
    expect(fs.readFileSync(path.join(root, REPLAY), 'utf8')).toBe('replay');
    expect(
      fs.readFileSync(
        path.join(root, 'data/campaign-backups/c1.json.gz'),
        'utf8',
      ),
    ).toBe('backup');
    expect(result.stdout).toContain(path.join(root, 'data'));
    expect(fs.existsSync(built)).toBe(false);
  });

  it('puts them into a dated folder when saves already lie there', () => {
    writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');
    write(path.join(built, REPLAY), 'new');
    writeCrashedSave(path.join(root, 'data/mekstation.db'), 'Morgan');
    write(path.join(root, REPLAY), 'old');

    const result = build();

    expect(result.status).toBe(0);
    const [dated, ...others] = datedFolders();
    expect(others).toEqual([]);
    expect(pilots(path.join(root, 'data/mekstation.db'))).toEqual(['Morgan']);
    expect(pilots(path.join(dated, 'mekstation.db'))).toEqual(['Natasha']);
    expect(fs.readFileSync(path.join(root, REPLAY), 'utf8')).toBe('old');
    expect(fs.readFileSync(path.join(dated, REPLAY), 'utf8')).toBe('new');
    expect(result.stdout).toContain(dated);
    expect(result.stdout).toContain('DATABASE_PATH');
  });

  it('stops while a server still has the saves open, and changes nothing', () => {
    const save = path.join(built, 'data/mekstation.db');
    const playing = openSave(save);
    try {
      playing.exec('CREATE TABLE pilots (name TEXT)');

      const result = build();

      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/still running/);
      expect(fs.existsSync(save)).toBe(true);
      expect(fs.existsSync(path.join(root, 'data'))).toBe(false);
    } finally {
      playing.close();
    }
    expect(build().status).toBe(0);
    expect(pilots(path.join(root, 'data/mekstation.db'))).toEqual([]);
  });

  it('stops when the saves cannot be moved', () => {
    writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');
    write(path.join(root, 'data'), 'a file where the folder belongs');

    const result = build();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(path.join(built, 'data'));
    expect(pilots(path.join(built, 'data/mekstation.db'))).toEqual(['Natasha']);
  });

  it('carries a damaged database unchanged', () => {
    write(path.join(built, 'data/mekstation.db'), 'not a database'.repeat(99));
    write(path.join(built, 'data/mekstation.db-wal'), 'its log');

    expect(build().status).toBe(0);
    expect(fs.readFileSync(path.join(root, 'data/mekstation.db'), 'utf8')).toBe(
      'not a database'.repeat(99),
    );
    expect(
      fs.readFileSync(path.join(root, 'data/mekstation.db-wal'), 'utf8'),
    ).toBe('its log');
  });

  it('takes a new dated folder each time and keeps the earlier ones', () => {
    writeCrashedSave(path.join(root, 'data/mekstation.db'), 'Morgan');
    for (const pilot of ['Natasha', 'Jaime', 'Phelan']) {
      writeCrashedSave(path.join(built, 'data/mekstation.db'), pilot);
      expect(build().status).toBe(0);
    }
    expect(
      datedFolders().flatMap((dir) => pilots(path.join(dir, 'mekstation.db'))),
    ).toEqual(['Natasha', 'Jaime', 'Phelan']);
  });

  it('ignores the stray log files a build copied without their database', () => {
    write(path.join(built, 'data/mekstation.db-wal'), 'copied by the build');

    const result = build();

    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(root, 'data'))).toBe(false);
  });
});

describe('a carry stopped halfway', () => {
  /**
   * Runs the carry in one process, over and over, on a fresh copy of the tree:
   * stopped at the first change to the disk, then at the second, and so on.
   * After a stop by 'kill' nothing of that run changes the disk any more. Keeps
   * the tree as the stop left it and as an undisturbed second run left it.
   */
  const DRIVER = `
    import fs from 'node:fs';
    import path from 'node:path';
    const [module, work, stopBy] = process.argv.slice(1);
    let left = Infinity;
    const cpSync = fs.cpSync.bind(fs);
    for (const name of ['mkdirSync', 'copyFileSync', 'fsyncSync', 'renameSync', 'rmdirSync', 'rmSync']) {
      const real = fs[name];
      fs[name] = (...args) => {
        left -= 1;
        if (left === 0 || (left < 0 && stopBy === 'kill')) {
          throw new Error('no space left on device');
        }
        return real(...args);
      };
    }
    const { keepSaves } = await import(module);
    const messages = [];
    for (let stopAt = 1; ; stopAt += 1) {
      const live = path.join(work, 'live');
      left = Infinity;
      fs.rmSync(live, { recursive: true, force: true });
      cpSync(path.join(work, 'template'), live, { recursive: true });
      left = stopAt;
      try {
        keepSaves(live, { say() {} });
        break;
      } catch (error) {
        messages.push(error.message);
      }
      left = Infinity;
      cpSync(live, path.join(work, 'stopped-' + stopAt), { recursive: true });
      keepSaves(live, { say() {} });
      cpSync(live, path.join(work, 'finished-' + stopAt), { recursive: true });
    }
    console.log(JSON.stringify(messages));`;

  /** The folders of a tree that hold both databases and the replay, complete. */
  function completeSets(tree: string): string[] {
    const inBuild = path.join(tree, '.next/standalone');
    const data = path.join(tree, 'data');
    const holdsReplay = (dir: string) => {
      const file = path.join(dir, REPLAY);
      return fs.existsSync(file) && fs.readFileSync(file, 'utf8') === 'new';
    };
    const dated = fs.existsSync(data) ? datedFolders(tree) : [];
    if (![inBuild, tree, ...dated].some(holdsReplay)) return [];
    return [path.join(inBuild, 'data'), data, ...dated]
      .filter((dir) =>
        ['mekstation.db', 'multiplayer-matches.db'].every((name) => {
          const file = path.join(dir, name);
          return fs.existsSync(file) && pilots(file).includes('Natasha');
        }),
      )
      .map((dir) => path.relative(tree, dir));
  }

  it.each([
    ['kill', 'an empty project folder', false],
    ['kill', 'other saves in the project folder', true],
    ['fail', 'an empty project folder', false],
    ['fail', 'other saves in the project folder', true],
  ])('loses nothing at any step (%s, %s)', (stopBy, _label, occupied) => {
    const template = path.join(root, 'template');
    for (const name of ['mekstation.db', 'multiplayer-matches.db']) {
      writeCrashedSave(
        path.join(template, '.next/standalone/data', name),
        'Natasha',
      );
    }
    write(path.join(template, '.next/standalone', REPLAY), 'new');
    if (occupied) {
      writeCrashedSave(path.join(template, 'data/mekstation.db'), 'Morgan');
      write(path.join(template, REPLAY), 'old');
    }

    const run = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        DRIVER,
        pathToFileURL(path.join(repoRoot, 'scripts/next/keep-saves.mjs')).href,
        root,
        stopBy,
      ],
      { encoding: 'utf8' },
    );

    expect(run.stderr).toBe('');
    const messages = JSON.parse(run.stdout) as string[];
    expect(messages.length).toBeGreaterThan(10);
    messages.forEach((message, index) => {
      expect(message).toContain('no space left on device');
      const stopped = path.join(root, `stopped-${index + 1}`);
      expect(completeSets(stopped)).not.toEqual([]);

      const finished = path.join(root, `finished-${index + 1}`);
      const [set, ...more] = completeSets(finished);
      expect(more).toEqual([]);
      expect(set).toMatch(occupied ? /^data.from-build-[\d-]+$/ : /^data$/);
      for (const left of ['data', 'simulation-reports']) {
        expect(
          fs.existsSync(path.join(finished, '.next/standalone', left)),
        ).toBe(false);
      }
      if (occupied) {
        expect(datedFolders(finished)).toHaveLength(1);
        expect(pilots(path.join(finished, 'data/mekstation.db'))).toEqual([
          'Morgan',
        ]);
        expect(fs.readFileSync(path.join(finished, REPLAY), 'utf8')).toBe(
          'old',
        );
      }
    });
  });
});

describe('npm start', () => {
  /** Starts a server that only prints where it would keep its files. */
  function start(env: Record<string, string> = {}) {
    for (const file of ['start-standalone.mjs', 'keep-saves.mjs']) {
      write(
        path.join(root, 'scripts/next', file),
        fs.readFileSync(path.join(repoRoot, 'scripts/next', file), 'utf8'),
      );
    }
    fs.symlinkSync(
      path.join(repoRoot, 'node_modules'),
      path.join(root, 'node_modules'),
      'junction',
    );
    write(
      path.join(built, 'server.js'),
      `process.chdir(__dirname);
       const { DATABASE_PATH, MULTIPLAYER_DB_PATH, REPLAY_LIBRARY_ROOT } = process.env;
       console.log('PORT ' + process.env.PORT);
       console.log('PATHS ' + JSON.stringify([DATABASE_PATH, MULTIPLAYER_DB_PATH, REPLAY_LIBRARY_ROOT]));`,
    );
    const inherited = { ...process.env };
    delete inherited.DATABASE_PATH;
    delete inherited.MULTIPLAYER_DB_PATH;
    delete inherited.REPLAY_LIBRARY_ROOT;
    delete inherited.PORT;
    const result = spawnSync(process.execPath, [START], {
      cwd: root,
      encoding: 'utf8',
      env: { ...inherited, ...env },
    });
    const paths = /^PATHS (.*)$/m.exec(result.stdout)?.[1];
    return { ...result, paths: paths ? JSON.parse(paths) : null };
  }

  it('is what package.json runs', () => {
    const { scripts } = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    );
    expect(scripts.start).toContain(START);
  });

  it('keeps the saves in the project folder and brings the old ones along', () => {
    writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');

    const { paths, status } = start();

    expect(status).toBe(0);
    expect(paths).toEqual([
      path.join(root, 'data/mekstation.db'),
      path.join(root, 'data/multiplayer-matches.db'),
      root,
    ]);
    expect(pilots(paths[0])).toEqual(['Natasha']);
  });

  it('leaves chosen paths alone and does not touch the project folder for them', () => {
    writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');
    const chosen = {
      DATABASE_PATH: path.join(root, 'elsewhere/mine.db'),
      MULTIPLAYER_DB_PATH: '../../elsewhere/matches.db',
      REPLAY_LIBRARY_ROOT: path.join(root, 'elsewhere'),
    };
    expect(start(chosen).paths).toEqual(Object.values(chosen));
    expect(fs.existsSync(path.join(root, 'data'))).toBe(false);
  });

  it('changes nothing for somebody who chose a path inside the build', () => {
    writeCrashedSave(path.join(built, 'data/mine.db'), 'Natasha');

    expect(start({ DATABASE_PATH: './data/mine.db' }).paths).toEqual([
      './data/mine.db',
      null,
      null,
    ]);
    expect(pilots(path.join(built, 'data/mine.db'))).toEqual(['Natasha']);
    expect(fs.existsSync(path.join(root, 'data'))).toBe(false);
  });

  it.each(['.env', '.env.production'])(
    'follows paths set in the %s of the build, and leaves the rest of it to Next',
    (file) => {
      writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');
      const mine = path.join(root, 'elsewhere/mine.db');
      write(path.join(built, file), `DATABASE_PATH="${mine}"\nPORT=4999\n`);

      const { paths, stdout, stderr } = start();

      expect(stderr).toBe('');
      expect(paths).toEqual([
        mine,
        path.join(root, 'data/multiplayer-matches.db'),
        root,
      ]);
      expect(stdout).toContain('PORT undefined');
    },
  );

  it('prefers the environment to the .env file', () => {
    write(path.join(built, '.env'), 'DATABASE_PATH=/from/the/file.db\n');
    const mine = path.join(root, 'elsewhere/mine.db');
    expect(start({ DATABASE_PATH: mine }).paths[0]).toBe(mine);
  });

  it('stops when it cannot read the .env file', () => {
    // Follows itself, so that no user can read it, an administrator included.
    fs.symlinkSync('.env', path.join(built, '.env'));
    const { paths, status, stderr } = start();
    expect(status).toBe(1);
    expect(stderr).toContain('.env');
    expect(paths).toBeNull();
  });

  it.each([
    ['the project folder', false],
    ['a dated folder', true],
  ])(
    'stops instead of opening an empty game when a build moved the chosen save to %s',
    (_label, occupied) => {
      writeCrashedSave(path.join(built, 'data/mekstation.db'), 'Natasha');
      if (occupied) write(path.join(root, 'data/notes.txt'), 'mine');
      expect(build().status).toBe(0);
      write(path.join(built, '.env'), 'DATABASE_PATH=./data/mekstation.db\n');

      const { paths, status, stderr } = start();

      const moved = path.join(
        occupied ? datedFolders()[0] : path.join(root, 'data'),
        'mekstation.db',
      );
      expect(status).toBe(1);
      expect(paths).toBeNull();
      expect(stderr).toContain(path.join(built, 'data/mekstation.db'));
      expect(stderr).toContain(moved);
      expect(pilots(moved)).toEqual(['Natasha']);
    },
  );

  it('does not start beside a server that still has the old saves open', async () => {
    const save = path.join(built, 'data/mekstation.db');
    const playing = spawn(
      process.execPath,
      [
        '-e',
        `const db = new (require(${JSON.stringify(path.join(repoRoot, 'node_modules/better-sqlite3'))}))(process.argv[1]);
         db.pragma('journal_mode = WAL'); db.exec('CREATE TABLE pilots (name TEXT)');
         console.log('open'); process.stdin.resume();`,
        save,
      ],
      { stdio: ['pipe', 'pipe', 'inherit'] },
    );
    fs.mkdirSync(path.dirname(save), { recursive: true });
    try {
      await new Promise((resolve) => playing.stdout.once('data', resolve));
      const { paths, status, stderr } = start();
      expect(status).toBe(1);
      expect(stderr).toMatch(/still running/);
      expect(paths).toBeNull();
    } finally {
      playing.stdin.end();
      await new Promise((resolve) => playing.once('exit', resolve));
    }
  });
});
