import { partIdFor } from '../partIdentity';

it.each([
  ['Medium Laser', 'medium-laser'],
  ['Medium Laser (R) (OMNIPOD)', 'medium-laser'],
  ['ISERMediumLaser (T)', 'er-medium-laser'],
  ['CLERMediumLaser (OMNIPOD)', 'clan-er-medium-laser'],
  ['AC/20', 'ac-20'],
  ['player-1::enemy-2::Autocannon/20', 'ac-20'],
  ['standard-armor-pt', 'standard-armor'],
  ['Standard Armor', 'standard-armor'],
  ['  Unlisted  Gizmo!  ', 'unlisted-gizmo'],
  ['???', 'part'],
])('names %s as %s, and that name as itself', (name, id) => {
  expect(partIdFor(name)).toBe(id);
  expect(partIdFor(id)).toBe(id);
});

it('keeps different parts apart', () => {
  const names = [
    'ER Medium Laser',
    'Clan ER Medium Laser',
    'internal-structure-lt',
    'internal-structure-rt',
    'ammo-lt-1',
    'ammo-lt-2',
    'ammo-lt-1-ammo-lrm-20',
    'ammo-lt-2-ammo-lrm-20',
    'ammo-lt-1-ammo-lrm-15',
  ];
  expect(new Set(names.map(partIdFor)).size).toBe(names.length);
});

// Ids of retired catalog records (retiredEquipment.test.ts).
it.each([
  ['clsrm2-ios-registry', 'srm2-ios'],
  ['ammo-lt-1-ammo-nac-10-registry', 'ammo-lt-1-ammo-nac-10'],
  [
    'ammo-left_torso-7-clan-streak-srm-4-ammo-registry',
    'ammo-left-torso-7-clan-streak-srm-4',
  ],
])('counts stored %s as %s', (stored, id) => {
  expect(partIdFor(stored)).toBe(id);
  expect(partIdFor(id)).toBe(id);
});
