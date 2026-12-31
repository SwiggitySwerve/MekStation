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
  });
});

it('has a default for each', () => {
  expect(parseArgs([])).toEqual({
    landform: 'valley',
    waters: ['river'],
    radii: [5, 8, 12, 17],
    seeds: 1000,
    from: 1,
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
  ['--landform', 'canyon'],
  ['--color', 'red'],
  ['--seeds', undefined],
])('refuses %s %s', (name, value) => {
  expect(() => parseArgs(value === undefined ? [name] : [name, value])).toThrow(
    Error,
  );
});

it('leaves out the sizes a landform cannot be made on', () => {
  expect(parseArgs(['--landform', 'coast']).radii).toEqual([8, 12, 17]);
  expect(parseArgs(['--landform', 'islands']).radii).toEqual([5, 8, 12, 17]);
});
