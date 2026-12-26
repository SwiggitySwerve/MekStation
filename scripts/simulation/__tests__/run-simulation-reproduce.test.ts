/**
 * A saved swarm output can be re-run battle by battle, and any difference from
 * what was saved is reported.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { parseSwarmArgs } from '../run-simulation-cli';
import { reproduce } from '../run-simulation-reproduce';
import { runSwarmMode } from '../run-simulation-swarm';

// A real swarm run without writes into the repository's simulation-reports/.
jest.mock('../../../packages/server/src/lib/replay-library', () => ({
  appendManifestEntry: jest.fn(),
}));
jest.mock(
  '../../../packages/server/src/lib/simulation-files/eventLogPersistence',
  () => ({ writeSwarmEventLog: jest.fn() }),
);

// Choosing a force needs the Battle Value of every unit on offer. Every
// twentieth unit is choice enough for two battles.
jest.mock(
  '../../../packages/server/src/services/encounter/bvCatalogPrewarmer',
  () => {
    const real = jest.requireActual<
      typeof import('../../../packages/server/src/services/encounter/bvCatalogPrewarmer')
    >('../../../packages/server/src/services/encounter/bvCatalogPrewarmer');
    return {
      ...real,
      prewarmCatalogBV: ((catalog, ...rest) =>
        real.prewarmCatalogBV(
          catalog.filter((_, index) => index % 20 === 0),
          ...rest,
        )) as typeof real.prewarmCatalogBV,
    };
  },
);

interface ISavedRun {
  seed: number;
  winner: string | null;
  turns: number;
  events: { type: string; payload: Record<string, unknown> }[];
  participants?: { unitId: string; aiVariant: string }[];
}

interface ISavedFile {
  schemaVersion: number;
  config: { mapRadius: number };
  runs: ISavedRun[];
}

let dir: string;
let savedPath: string;
let savedText: string;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-reproduce-'));
  savedPath = path.join(dir, 'swarm.json');
  const side = {
    bvBudget: 3000,
    unitCount: 1,
    aiVariant: 'default',
    pilotStrategy: 'template',
    pilotSkillBand: 'regular',
  } as const;
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const write = jest
    .spyOn(process.stdout, 'write')
    .mockImplementation(() => true);
  const exit = jest
    .spyOn(process, 'exit')
    .mockImplementation((() => undefined) as () => never);
  await runSwarmMode(
    {
      runs: 2,
      seed: 1001,
      mapRadius: 6,
      terrainBiome: 'temperate',
      output: savedPath,
      sideA: { ...side },
      sideB: { ...side, aiVariant: 'aggressive' },
    },
    'reproduce-test.json',
  );
  log.mockRestore();
  write.mockRestore();
  exit.mockRestore();
  savedText = fs.readFileSync(savedPath, 'utf-8');
}, 600_000);

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Write an edited copy of the saved file and return its path. */
function altered(name: string, edit: (file: ISavedFile) => void): string {
  const file = JSON.parse(savedText) as ISavedFile;
  edit(file);
  const target = path.join(dir, `${name}.json`);
  fs.writeFileSync(target, JSON.stringify(file));
  return target;
}

async function run(
  file: string,
  runNumber?: string,
): Promise<{ exitCode: number; text: string }> {
  const lines: string[] = [];
  const exitCode = await reproduce(file, runNumber, (line) => lines.push(line));
  return { exitCode, text: lines.join('\n') };
}

describe('reproducing a saved swarm battle', () => {
  it('matches every battle and leaves the file untouched', async () => {
    const { exitCode, text } = await run(savedPath);

    expect(text).toMatch(/Run 1 \(seed 1001\): same result, \d+ events match/);
    expect(text).toMatch(/Run 2 \(seed 1002\): same result, \d+ events match/);
    expect(exitCode).toBe(0);
    expect(fs.readFileSync(savedPath, 'utf-8')).toBe(savedText);
  }, 120_000);

  it('re-runs only the battle picked by --run', async () => {
    const { exitCode, text } = await run(savedPath, '2');

    expect(text).toContain('Run 2 (seed 1002): same result');
    expect(text).not.toContain('Run 1');
    expect(exitCode).toBe(0);
  }, 120_000);

  it('names the first event that differs', async () => {
    const file = altered('event', (saved) => {
      saved.runs[0].events[4].payload.tampered = true;
    });
    const saved = JSON.parse(savedText) as ISavedFile;

    const { exitCode, text } = await run(file, '1');

    expect(text).toContain(
      `Run 1 (seed 1001): differs at event 5 (${saved.runs[0].events[4].type}, turn `,
    );
    expect(text).toContain('phase ');
    expect(text).toContain('payload.tampered was saved as true');
    expect(exitCode).toBe(1);
  }, 120_000);

  it('reports an altered winner', async () => {
    const file = altered('winner', (saved) => {
      saved.runs[0].winner = 'nobody';
    });

    const { exitCode, text } = await run(file, '1');

    expect(text).toContain('winner was saved as "nobody"');
    expect(exitCode).toBe(1);
  }, 120_000);

  it('reports a missing last event', async () => {
    const file = altered('short', (saved) => {
      saved.runs[0].events.pop();
    });

    const { exitCode, text } = await run(file, '1');

    expect(text).toContain('the saved run has no such event');
    expect(exitCode).toBe(1);
  }, 120_000);
});

describe('files that cannot be reproduced', () => {
  const refuses = async (
    file: string,
    message: RegExp,
    runNumber?: string,
  ): Promise<void> => {
    await expect(run(file, runNumber)).rejects.toThrow(message);
  };

  it('refuses a missing file and one that is not JSON', async () => {
    await refuses(path.join(dir, 'absent.json'), /Cannot read .*absent\.json/);
    const text = path.join(dir, 'text.json');
    fs.writeFileSync(text, 'not json');
    await refuses(text, /is not JSON/);
  });

  it('refuses other JSON, an older schema and a preset report', async () => {
    const other = path.join(dir, 'other.json');
    fs.writeFileSync(other, '{"hello":1}');
    await refuses(other, /is not a swarm output/);
    await refuses(
      altered('old', (saved) => {
        saved.schemaVersion = 1;
      }),
      /schemaVersion 1; only 2/,
    );
    const preset = path.join(dir, 'preset.json');
    fs.writeFileSync(
      preset,
      '{"generatedBy":"x","config":{},"failedSeeds":[]}',
    );
    await refuses(preset, /preset-mode report.*no events/);
  });

  it('refuses a run without participants', async () => {
    await refuses(
      altered('bare', (saved) => {
        delete saved.runs[1].participants;
      }),
      /Run 2 .*no saved participants/,
    );
  });

  it.each(['0', '3', '1.5', 'x', ''])('refuses --run=%s', async (value) => {
    await refuses(savedPath, /--run: .*1 to 2/, value);
  });

  it('refuses a unit that is no longer in the catalog', async () => {
    await refuses(
      altered('gone', (saved) => {
        saved.runs[0].participants![0].unitId = 'no-such-unit';
      }),
      /Run 1 .*no-such-unit/,
    );
  });

  it('refuses an AI variant it does not know', async () => {
    await refuses(
      altered('ai', (saved) => {
        saved.runs[0].participants![0].aiVariant = 'reckless';
      }),
      /Run 1 .*reckless/,
    );
  });
});

describe('the --reproduce command line', () => {
  it('reads --reproduce and --run', () => {
    expect(parseSwarmArgs(['--reproduce=a.json', '--run=2']).reproduce).toEqual(
      { path: 'a.json', run: '2' },
    );
  });

  it.each(['--config=c.json', '--count=3', '--seed=1', '--output=o'])(
    'rejects --reproduce with %s',
    (flag) => {
      const parse = (): unknown => parseSwarmArgs(['--reproduce=a.json', flag]);
      expect(parse).toThrow(`"${flag}"`);
      expect(parse).toThrow(/--reproduce, --run/);
    },
  );

  it('rejects an empty --reproduce path', () => {
    expect(() => parseSwarmArgs(['--reproduce='])).toThrow('--reproduce: ');
  });
});
