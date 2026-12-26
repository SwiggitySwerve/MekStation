import { hasTroopersAntiMekGear } from '../infantrySourceMounts';

const troopersCarry = (name: string) =>
  hasTroopersAntiMekGear([{ name, location: 'TROOPERS' }]);

// EquipmentType.java:873-897 (MegaMek 48fcb2f64) finds equipment by its
// internal name or its display name, in any letter case.
describe('hasTroopersAntiMekGear', () => {
  it.each(['AntiMekGear', 'antimekgear', 'Anti-Mek Gear', 'anti-mek gear'])(
    'knows %s',
    (name) => {
      expect(troopersCarry(name)).toBe(true);
    },
  );

  it.each(['AntiMek Gear', 'Anti-MekGear'])('does not know %s', (name) => {
    expect(troopersCarry(name)).toBe(false);
  });
});
