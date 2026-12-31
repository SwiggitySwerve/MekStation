import { parseArgs } from '../check-maps';

it('reads the landforms, radii and seeds', () => {
  expect(
    parseArgs(['--radius', '8,12', '--seeds', '250', '--from', '751']),
  ).toEqual({ landform: 'valley', radii: [8, 12], seeds: 250, from: 751 });
});

it('has a default for each', () => {
  expect(parseArgs([])).toEqual({
    landform: 'valley',
    radii: [5, 8, 12, 17],
    seeds: 1000,
    from: 1,
  });
});

it.each([
  ['--radius', '9'],
  ['--seeds', '0'],
  ['--seeds', 'many'],
  ['--from', '1.5'],
  ['--landform', 'plain'],
  ['--color', 'red'],
  ['--seeds', undefined],
])('refuses %s %s', (name, value) => {
  expect(() => parseArgs(value === undefined ? [name] : [name, value])).toThrow(
    Error,
  );
});
