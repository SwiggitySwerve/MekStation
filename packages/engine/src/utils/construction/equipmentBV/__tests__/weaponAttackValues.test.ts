import {
  weaponAttackValueBracket,
  weaponAttackValues,
} from '../weaponAttackValues';

it.each([
  ['medium-laser', 2, [], [10, 0, 0, 0]],
  ['er-ppc', 1, [], [10, 10, 10, 0]],
  ['clan-er-ppc', 1, [], [15, 15, 15, 0]],
  // Artemis IV adds a hit per five missiles, for the linked launcher only.
  ['lrm-20', 2, ['iv', undefined], [28, 28, 28, 0]],
  ['srm-6', 1, ['iv'], [10, 0, 0, 0]],
  // High-explosive at short range, extended-range beyond medium.
  ['atm-9', 1, [], [21, 14, 7, 7]],
  // Short-range missiles at short range hit for two points each.
  ['mml-7', 1, [], [8, 4, 4, 0]],
] as const)('%s x%i with %j deals %j', (id, count, links, values) => {
  expect(weaponAttackValues(id, count, links)).toEqual(values);
});

it('gives nothing for a weapon MegaMek has no values for', () => {
  expect(weaponAttackValues('improved-medium-laser', 1)).toBeUndefined();
});

it.each([
  ['medium-laser', 'short'],
  ['lb-2-x-ac', 'extreme'],
  // It holds short-range missiles until it is loaded with others.
  ['mml-7', 'short'],
  // Its values work out per round; the standard ones reach medium range.
  ['atm-9', 'medium'],
  ['tag', undefined],
] as const)('has %s fire last at %s range', (id, bracket) => {
  expect(weaponAttackValueBracket(id)).toBe(bracket);
});
