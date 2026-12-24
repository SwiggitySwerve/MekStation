import { displayPartNames } from '../partDisplayName';

describe('displayPartNames', () => {
  it.each([
    ['Ammo Rounds (left_torso-0-ac-20-ammo)', 'AC/20 Ammo, Left Torso'],
    ['Ammo Rounds (lt-1-ammo-lrm-5)', 'LRM 5 Ammo, Left Torso'],
    ['Ammo Rounds (right_torso-10-ac-20-ammo-2)', 'AC/20 Ammo, Right Torso'],
    ['ammo-left_torso-0-ac-20-ammo', 'AC/20 Ammo, Left Torso'],
    ['Internal Structure (left_leg)', 'Internal Structure, Left Leg'],
    ['Internal Structure (CT)', 'Internal Structure, Center Torso'],
    ['internal-structure-left_leg', 'Internal Structure, Left Leg'],
    ['Ammo Rounds (Any)', 'Ammo Rounds'],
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
