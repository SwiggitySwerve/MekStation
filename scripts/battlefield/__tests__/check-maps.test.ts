import { parseArgs } from '../check-maps';

it('reads the landforms, radii and seeds', () => {
  expect(
    parseArgs(['--radius', '8,12', '--seeds', '250', '--from', '751']),
  ).toEqual({
    landform: 'valley',
    climate: 'temperate',
    waters: ['river'],
    sizes: [{ radius: 8 }, { radius: 12 }],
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
  expect(parseArgs(args)).toMatchObject({ settlement: 'town' });
  for (const kind of ['city', 'castle'])
    expect(() => parseArgs(['--settlement', kind])).toThrow(Error);
});

it('says what cannot go together', () => {
  expect(() =>
    parseArgs(['--settlement', 'farmland', '--climate', 'frozen']),
  ).toThrow(
    'These cannot go together: --climate frozen --landform valley --settlement farmland',
  );
  expect(() => parseArgs(['--water', 'lake'])).toThrow(
    'These cannot go together: --climate temperate --landform valley --water lake',
  );
});

it('reads who holds ramparts', () => {
  expect(parseArgs(['--works', 'south']).works).toBe('south');
  expect(parseArgs([])).not.toHaveProperty('works');
});

it('takes a rectangle by its name', () => {
  expect(parseArgs(['--shape', 'long']).sizes).toEqual([
    { radius: 19, halfWidth: 11 },
  ]);
});

it('takes a landform the sandbox does not offer yet', () => {
  const argv = ['--landform', 'mountain_side', '--shape', 'wide'];
  expect(parseArgs(argv)).toMatchObject({
    landform: 'mountain_side',
    waters: ['none'],
    sizes: [{ radius: 10, halfWidth: 20 }],
  });
});

it('has a default for each', () => {
  expect(parseArgs([])).toEqual({
    landform: 'valley',
    climate: 'temperate',
    waters: ['river'],
    sizes: [{ radius: 5 }, { radius: 8 }, { radius: 12 }, { radius: 17 }],
    seeds: 1000,
    from: 1,
    rows: 'usual',
    settlement: 'none',
  });
});

it('takes every water of the landform, or the one asked for', () => {
  expect(parseArgs(['--landform', 'hills']).waters).toEqual([
    'none',
    'lake',
    'river',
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
  ['--radius', '19'],
  ['--shape', 'square'],
  ['--seeds', '0'],
  ['--seeds', 'many'],
  ['--from', '1.5'],
  ['--landform', 'nowhere'],
  ['--color', 'red'],
  ['--rows', 'edge'],
  ['--works', 'east'],
  ['--kind', 'trenches'],
  ['--seeds', undefined],
])('refuses %s %s', (name, value) => {
  expect(() => parseArgs(value === undefined ? [name] : [name, value])).toThrow(
    Error,
  );
});

it('leaves out the sizes a landform cannot be made on', () => {
  const radiiOf = (landform: string) =>
    parseArgs(['--landform', landform]).sizes.map(({ radius }) => radius);
  expect(radiiOf('coast')).toEqual([8, 12, 17]);
  expect(radiiOf('islands')).toEqual([8, 12, 17]);
  expect(() => parseArgs(['--landform', 'islands', '--radius', '5'])).toThrow(
    'Islands need a map of radius 8 or more.',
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
