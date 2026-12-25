import { displayPartNames, withUnitNames } from '../partDisplayName';

describe('displayPartNames', () => {
  it.each([
    ['Ammo Rounds (left_torso-0-ac-20-ammo)', 'AC/20 Ammo, Left Torso'],
    ['Ammo Rounds (lt-1-ammo-lrm-5)', 'LRM 5 Ammo, Left Torso'],
    ['Ammo Rounds (right_torso-10-ac-20-ammo-2)', 'AC/20 Ammo, Right Torso'],
    ['Ammo Rounds (one-shot-srm-4-1)', 'SRM 4 Ammo'],
    [
      'Ammo Rounds (one-shot-no-such-gun-1)',
      'Ammo Rounds (one-shot-no-such-gun-1)',
    ],
    ['ammo-left_torso-0-ac-20-ammo', 'AC/20 Ammo, Left Torso'],
    ['Internal Structure (left_leg)', 'Internal Structure, Left Leg'],
    ['Internal Structure (CT)', 'Internal Structure, Center Torso'],
    ['internal-structure-left_leg', 'Internal Structure, Left Leg'],
    ['Ammo Rounds (Any)', 'Ammo Rounds'],
    ['Daily maintenance for 1 units', 'Daily maintenance for 1 unit'],
    ['Daily maintenance for 11 units', 'Daily maintenance for 11 units'],
  ])('reads %s as %s', (saved, shown) => {
    expect(displayPartNames(saved)).toBe(shown);
  });

  it('rewrites the names inside a sentence and leaves other text alone', () => {
    expect(
      displayPartNames(
        'Ordered 6 Ammo Rounds (lt-1-ammo-lrm-5) for stores (Terra)',
      ),
    ).toBe('Ordered 6 LRM 5 Ammo, Left Torso for stores (Terra)');
    expect(displayPartNames('ammo-lrm-20')).toBe('ammo-lrm-20');
    expect(displayPartNames('AC/20 Ammo, Left Torso')).toBe(
      'AC/20 Ammo, Left Torso',
    );
  });
});

it('calls units by name, and never a part of a longer id', () => {
  const units = [
    { unitId: 'unit-1', unitName: 'Atlas' },
    { unitId: 'unit-10', unitName: 'Locust' },
  ];
  expect(withUnitNames('Repair blocked for unit-1: missing parts', units)).toBe(
    'Repair blocked for Atlas: missing parts',
  );
  expect(withUnitNames('Repair completed for unit-10', units)).toBe(
    'Repair completed for Locust',
  );
  expect(withUnitNames('Salvage of battle-unit-1', units)).toBe(
    'Salvage of battle-unit-1',
  );
});
