import { fullChassis, unitNameIncludes } from '../composeUnitName';

const madCat = {
  name: 'Mad Cat Prime',
  chassis: 'Mad Cat',
  variant: 'Prime',
  clanName: 'Timber Wolf',
};

it.each(['mad cat', 'Timber Wolf', 'timber wolf pr', 'Prime', ' (timber ', ''])(
  'finds the Mad Cat Prime by %j',
  (search) => expect(unitNameIncludes(madCat, search)).toBe(true),
);

it('does not find it by another name', () => {
  expect(unitNameIncludes(madCat, 'dire wolf')).toBe(false);
});

it('writes the Clan name behind the chassis, as MegaMek does', () => {
  expect(fullChassis(madCat)).toBe('Mad Cat (Timber Wolf)');
  expect(fullChassis({ chassis: 'Atlas' })).toBe('Atlas');
});
