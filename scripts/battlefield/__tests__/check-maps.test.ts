import { parseArgs } from '../check-maps';

it('reads the landforms, radii and seeds', () => {
  expect(
    parseArgs(['--radius', '8,12', '--seeds', '250', '--from', '751']),
  ).toEqual({
    landform: 'valley',
    waters: ['river'],
    radii: [8, 12],
    seeds: 250,
    from: 751,
    rows: 'usual',
    settlement: 'none',
  });
});

it('reads the rows of hidden forces', () => {
  expect(parseArgs(['--rows', 'hidden']).rows).toBe('hidden');
});

it('reads the settlement, and refuses one that cannot stand there', () => {
  const args = ['--settlement', 'town', '--landform', 'hills'];
  expect(parseArgs(args)).toMatchObject({
    waters: ['none', 'river', 'lake'],
    settlement: 'town',
  });
  for (const kind of ['village', 'castle'])
    expect(() => parseArgs(['--settlement', kind])).toThrow(Error);
});

it('has a default for each', () => {
  expect(parseArgs([])).toEqual({
    landform: 'valley',
    waters: ['river'],
    radii: [5, 8, 12, 17],
    seeds: 1000,
    from: 1,
    rows: 'usual',
    settlement: 'none',
  });
});

it('takes every water of the landform, or the one asked for', () => {
  expect(parseArgs(['--landform', 'hills']).waters).toEqual([
    'none',
    'river',
    'lake',
  ]);
  // In either order.
  expect(parseArgs(['--water', 'lake', '--landform', 'plain']).waters).toEqual([
    'lake',
  ]);
});

it.each([
  ['--water', 'sea'],
  // The valley is offered with a river only.
  ['--water', 'lake'],
  ['--radius', '9'],
  ['--seeds', '0'],
  ['--seeds', 'many'],
  ['--from', '1.5'],
  ['--landform', 'nowhere'],
  ['--color', 'red'],
  ['--rows', 'edge'],
  ['--seeds', undefined],
])('refuses %s %s', (name, value) => {
  expect(() => parseArgs(value === undefined ? [name] : [name, value])).toThrow(
    Error,
  );
});

it('takes the pairs of a climate that can be made', () => {
  const of = (landform: string, climate: string) =>
    parseArgs(['--landform', landform, '--climate', climate]).waters;
  expect(of('plain', 'frozen')).toEqual([
    'none',
    'frozen_lake',
    'frozen_river',
  ]);
  // In either order.
  expect(
    parseArgs([
      '--climate',
      'dry',
      '--landform',
      'valley',
      '--water',
      'dry_bed',
    ]).waters,
  ).toEqual(['dry_bed']);
});

it.each([
  [['--climate', 'mild']],
  // An airless site has no river, a valley needs one.
  [['--climate', 'airless']],
])('refuses %j', (argv) => {
  expect(() => parseArgs(argv)).toThrow(Error);
});
