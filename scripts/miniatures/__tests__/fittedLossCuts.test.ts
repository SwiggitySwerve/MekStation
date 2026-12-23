/**
 * The writer of the fitted loss cuts: which losses it takes from a folder of
 * fit and result files, the order it writes, what it refuses and what
 * `--check` compares.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildFittedLossCuts,
  committedFaults,
  FITTED_LOSS_CUTS_FILE,
  REJECTED_LOSSES,
  rejectedListFaults,
  runFittedLossCuts,
  serializeFittedLossCuts,
} from '../fittedLossCuts';

const models = new Map(
  ['alpha', 'beta', 'gamma'].map((id, i) => [
    id,
    { id, board: { sha256: String(i).repeat(64) } },
  ]),
);

const box = (z: number) => ({
  point: [0, 0, z],
  normal: [0, 0, -1],
  lo: [null, null, null],
  hi: [0, null, null],
});
const leftLeg = {
  'left-foot': box(3),
  'left-thigh': box(9),
  'left-shin': box(6),
};

let root: string;
let folder: string;
let out: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fits-'));
  folder = join(root, 'fit');
  mkdirSync(folder);
  mkdirSync(join(root, 'result'));
  out = join(root, 'out.json');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A batch: its fit file, and a result that calls these losses new. */
function batch(
  name: string,
  fits: unknown,
  losses: Record<string, Record<string, string>>,
) {
  const prints = Object.fromEntries(
    Object.entries(losses).map(([id, states]) => [
      id,
      Object.fromEntries(
        Object.entries(states).map(([loss, status]) => [loss, { status }]),
      ),
    ]),
  );
  writeFileSync(join(folder, `${name}.json`), JSON.stringify(fits));
  writeFileSync(
    join(root, 'result', `${name}.json`),
    JSON.stringify({ model: 'x', prints }),
  );
}

function twoBatches() {
  batch(
    'b01',
    { beta: { ...leftLeg, head: box(9) } },
    { beta: { left_leg: 'new', head: 'new' } },
  );
  batch('b02', { alpha: { head: box(8) } }, { alpha: { head: 'new' } });
}

describe('buildFittedLossCuts', () => {
  it('writes prints by id and sections in body order', () => {
    twoBatches();
    const built = buildFittedLossCuts(folder, models);

    expect(Object.keys(built)).toEqual(['alpha', 'beta']);
    expect(Object.keys(built.beta.cuts)).toEqual([
      'head',
      'left-thigh',
      'left-shin',
      'left-foot',
    ]);
    expect(built.beta.mesh).toBe('1'.repeat(16));
    expect(built.alpha.cuts.head).toEqual([
      0,
      0,
      8,
      0,
      0,
      -1,
      null,
      null,
      null,
      0,
      null,
      null,
    ]);
  });

  it('writes one line for each section', () => {
    twoBatches();
    const built = buildFittedLossCuts(folder, models);
    const text = serializeFittedLossCuts(built);

    expect(JSON.parse(text)).toEqual(built);
    expect(text).toContain(
      '\n      "head": [0, 0, 8, 0, 0, -1, null, null, null, 0, null, null]\n',
    );
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('takes only the losses that the result calls new', () => {
    batch(
      'b01',
      { alpha: { head: box(8), ...leftLeg }, beta: { head: box(8) } },
      { alpha: { head: 'new', left_leg: 'today' }, beta: { head: 'today' } },
    );
    const built = buildFittedLossCuts(folder, models);
    expect(Object.keys(built)).toEqual(['alpha']);
    expect(Object.keys(built.alpha.cuts)).toEqual(['head']);
  });

  it('leaves alone a fit file without a result file', () => {
    twoBatches();
    writeFileSync(
      join(folder, 'try.json'),
      JSON.stringify({ alpha: { head: box(1) } }),
    );
    expect(buildFittedLossCuts(folder, models).alpha.cuts.head[2]).toBe(8);
  });

  it.each([
    ['a batch', ['b02'], ['alpha']],
    ['a batch file', ['b01.json'], ['beta']],
    ['a print', ['beta'], ['beta']],
    ['a batch and a print', ['b02', 'beta'], ['alpha', 'beta']],
  ])('writes only %s that is asked for', (_, only, prints) => {
    twoBatches();
    expect(Object.keys(buildFittedLossCuts(folder, models, only))).toEqual(
      prints,
    );
  });

  it.each([
    [
      'a print without a manifest entry',
      { delta: { head: box(1) } },
      { delta: { head: 'new' } },
      'delta: no manifest entry',
    ],
    [
      'an unknown section',
      { alpha: { head: box(1), pelvis: box(1) } },
      { alpha: { head: 'new' } },
      'pelvis: unknown section',
    ],
    [
      'an unknown loss',
      { alpha: { head: box(1) } },
      { alpha: { tail: 'new' } },
      'tail: unknown loss',
    ],
    [
      'a loss with only a part of its sections',
      { alpha: { 'left-thigh': box(1), 'left-shin': box(1) } },
      { alpha: { left_leg: 'new' } },
      'left_leg: no box for left-foot',
    ],
    [
      'a new loss without any box',
      {},
      { alpha: { head: 'new' } },
      'head: no box for head',
    ],
    [
      'a normal that is not a unit',
      { alpha: { head: { ...box(1), normal: [0, 0, 2] } } },
      { alpha: { head: 'new' } },
      'unit',
    ],
    [
      'an empty box',
      { alpha: { head: { ...box(1), lo: [0, null, null] } } },
      { alpha: { head: 'new' } },
      'empty box',
    ],
    [
      'a vector without three numbers',
      { alpha: { head: { ...box(1), point: [0, 0] } } },
      { alpha: { head: 'new' } },
      'three',
    ],
  ])('refuses %s', (_, fits, losses, reason) => {
    batch('b01', fits, losses);
    expect(() => buildFittedLossCuts(folder, models)).toThrow(reason);
  });

  it('refuses a print that two batches fit', () => {
    batch('b01', { alpha: { head: box(1) } }, { alpha: { head: 'new' } });
    batch('b02', { alpha: { head: box(2) } }, { alpha: { head: 'new' } });
    expect(() => buildFittedLossCuts(folder, models)).toThrow('twice');
  });

  it('refuses a print that is asked for and has nothing new', () => {
    twoBatches();
    expect(() => buildFittedLossCuts(folder, models, ['gamma'])).toThrow(
      'gamma: no new cut',
    );
  });

  it('refuses a folder that fits nothing, so it cannot empty the data', () => {
    expect(() => buildFittedLossCuts(folder, models)).toThrow('no new cut');
    batch('b01', {}, { alpha: { head: 'today' } });
    expect(() => buildFittedLossCuts(folder, models)).toThrow('no new cut');
  });
});

describe('the rejected losses', () => {
  const rejected = { alpha: { head: 'looks worse' } };

  it('are left out, and the other losses of the print are taken', () => {
    batch(
      'b01',
      { alpha: { head: box(8), ...leftLeg } },
      { alpha: { head: 'new', left_leg: 'new' } },
    );
    const built = buildFittedLossCuts(folder, models, [], rejected);
    expect(Object.keys(built.alpha.cuts)).toEqual([
      'left-thigh',
      'left-shin',
      'left-foot',
    ]);
  });

  it('leave out a print that has nothing else', () => {
    twoBatches();
    expect(
      Object.keys(buildFittedLossCuts(folder, models, [], rejected)),
    ).toEqual(['beta']);
  });

  it('are left out by the writer and by --check', () => {
    twoBatches();
    runFittedLossCuts([folder], out, models, rejected);
    expect(Object.keys(JSON.parse(readFileSync(out, 'utf8')))).toEqual([
      'beta',
    ]);
    expect(
      runFittedLossCuts([folder, '--check'], out, models, rejected),
    ).toContain('Verified 1');
  });

  it('are a fault of committed data that still has their boxes', () => {
    twoBatches();
    runFittedLossCuts([folder], out, models, {});
    expect(() => runFittedLossCuts(['--check'], out, models, rejected)).toThrow(
      'alpha head: rejected, looks worse',
    );
  });

  it('name released prints and fitted losses, each with a reason', () => {
    expect(Object.keys(REJECTED_LOSSES).length).toBeGreaterThan(0);
    expect(rejectedListFaults(REJECTED_LOSSES)).toEqual([]);
    expect(
      rejectedListFaults(
        { alpha: { tail: 'x', head: '' }, delta: { head: 'x' } },
        models,
      ),
    ).toEqual([
      'alpha tail: unknown loss',
      'alpha head: needs a reason',
      'delta: not a released print',
    ]);
  });
});

describe('committedFaults', () => {
  const entry = {
    mesh: '0'.repeat(16),
    cuts: { head: [0, 0, 8, 0, 0, -1, null, null, null, 0, null, null] },
  };

  it('passes a good entry of a released print', () => {
    expect(committedFaults({ alpha: entry }, models)).toEqual([]);
  });

  it('names a bad entry, an unknown print and another mesh', () => {
    const faults = committedFaults(
      { alpha: { ...entry, cuts: {} }, beta: entry, delta: entry },
      models,
    );
    expect(faults).toEqual([
      'alpha: no cuts',
      'beta: fitted to another mesh',
      'delta: not a released print',
    ]);
  });

  it('finds none in the committed data', () => {
    const committed = JSON.parse(readFileSync(FITTED_LOSS_CUTS_FILE, 'utf8'));
    expect(committedFaults(committed)).toEqual([]);
  });
});

describe('runFittedLossCuts', () => {
  it('writes the file, then passes --check', () => {
    twoBatches();
    runFittedLossCuts([folder], out, models);
    expect(Object.keys(JSON.parse(readFileSync(out, 'utf8')))).toEqual([
      'alpha',
      'beta',
    ]);
    expect(runFittedLossCuts([folder, '--check'], out, models)).toContain(
      'Verified 2',
    );
  });

  it('checks the prints that the file has, when none are named', () => {
    twoBatches();
    runFittedLossCuts([folder, 'alpha'], out, models);
    expect(runFittedLossCuts([folder, '--check'], out, models)).toContain(
      'Verified 1',
    );
    expect(() =>
      runFittedLossCuts([folder, 'b01', '--check'], out, models),
    ).toThrow('out of date');
  });

  it.each(['{}', '[]', '42', 'null'])(
    'fails --check on data without a print: %s',
    (data) => {
      writeFileSync(out, data);
      expect(() => runFittedLossCuts(['--check'], out, models)).toThrow(
        'holds no prints',
      );
    },
  );

  it('fails --check on other bytes and leaves the file alone', () => {
    twoBatches();
    runFittedLossCuts([folder], out, models);
    const changed = readFileSync(out, 'utf8').replace('[0, 0, 8,', '[0, 0, 7,');
    writeFileSync(out, changed);
    expect(() => runFittedLossCuts([folder, '--check'], out, models)).toThrow(
      'out of date',
    );
    expect(readFileSync(out, 'utf8')).toBe(changed);
  });

  it('validates the file against the manifest without a folder', () => {
    twoBatches();
    runFittedLossCuts([folder], out, models);
    for (const args of [['--check'], [join(root, 'gone'), '--check']])
      expect(runFittedLossCuts(args, out, models)).toContain('Validated 2');
    const remade = new Map(models).set('alpha', {
      id: 'alpha',
      board: { sha256: '9'.repeat(64) },
    });
    for (const args of [['--check'], [folder, '--check']])
      expect(() => runFittedLossCuts(args, out, remade)).toThrow(
        'alpha: fitted to another mesh',
      );
  });

  it('does not stamp the same boxes with another mesh', () => {
    twoBatches();
    runFittedLossCuts([folder], out, models);
    const before = readFileSync(out, 'utf8');
    const remade = new Map(models).set('alpha', {
      id: 'alpha',
      board: { sha256: '9'.repeat(64) },
    });

    expect(() => runFittedLossCuts([folder], out, remade)).toThrow(
      'alpha: the board mesh changed and the boxes of head did not',
    );
    expect(readFileSync(out, 'utf8')).toBe(before);

    // Boxes that were fitted again carry the new mesh.
    batch('b02', { alpha: { head: box(7) } }, { alpha: { head: 'new' } });
    runFittedLossCuts([folder], out, remade);
    expect(JSON.parse(readFileSync(out, 'utf8')).alpha.mesh).toBe(
      '9'.repeat(16),
    );
  });

  it.each([
    ['one loss is refitted', 7, {}],
    ['one loss is rejected', 8, { alpha: { head: 'looks worse' } }],
  ])(
    'does not give the old boxes of a print a new mesh when %s',
    (_, headZ, rejected) => {
      const fit = (head: number, leg: typeof leftLeg) =>
        batch(
          'b01',
          { alpha: { head: box(head), ...leg } },
          { alpha: { head: 'new', left_leg: 'new' } },
        );
      fit(8, leftLeg);
      runFittedLossCuts([folder], out, models, {});
      const before = readFileSync(out, 'utf8');
      const remade = new Map(models).set('alpha', {
        id: 'alpha',
        board: { sha256: '9'.repeat(64) },
      });
      fit(headZ, leftLeg);

      expect(() => runFittedLossCuts([folder], out, remade, rejected)).toThrow(
        'alpha: the board mesh changed and the boxes of left-thigh, left-shin, left-foot did not',
      );
      expect(readFileSync(out, 'utf8')).toBe(before);

      // Once every box that is taken was fitted again, the new mesh is given.
      fit(headZ, {
        'left-foot': box(2),
        'left-thigh': box(8),
        'left-shin': box(5),
      });
      runFittedLossCuts([folder], out, remade, rejected);
      expect(JSON.parse(readFileSync(out, 'utf8')).alpha.mesh).toBe(
        '9'.repeat(16),
      );
    },
  );

  it('asks for the folder', () => {
    expect(() => runFittedLossCuts([], out, models)).toThrow('Usage');
    expect(() => runFittedLossCuts([join(root, 'gone')], out, models)).toThrow(
      'gone',
    );
  });
});
