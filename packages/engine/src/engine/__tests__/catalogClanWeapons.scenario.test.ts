/** Clan weapons of catalog BattleMechs hit as hard and as far as they should. */
import { GameEventType } from '@/types/gameplay';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const MIXED = 'battlemechs/5-civil-war/standard/Kodiak (Cale)';

const weaponsOf = (unit: string) => catalogBattle(unit, 10).attacker.weapons;

describe('Clan weapons of a catalog BattleMech in battle', () => {
  it('fires the Clan ER Medium Laser of a Clan chassis', () => {
    // CLERMediumLaser.java: 7 damage at 5/10/15 (48fcb2f64); the Inner Sphere
    // laser does 5 and cannot reach 13 hexes.
    const unit = 'battlemechs/3-succession-wars/advanced/Annihilator C';
    const laser = weaponsOf(unit).find(({ ammoWeaponType }) =>
      ammoWeaponType?.endsWith('er-medium-laser'),
    );
    expect(laser).toMatchObject({
      damage: 7,
      shortRange: 5,
      mediumRange: 10,
      longRange: 15,
    });
    const { events } = catalogBattle(unit, 13).fire([laser!.id], [6, 6]);
    const hit = events.find(({ type }) => type === GameEventType.DamageApplied);
    expect(hit?.payload).toMatchObject({ damage: 7 });
  });

  it('reads each weapon of a mixed chassis from its critical slots', () => {
    const lasers = weaponsOf(MIXED).filter(
      ({ location, name }) =>
        location === 'LEFT_ARM' && name.startsWith('ER Medium Laser'),
    );
    expect(lasers.map(({ damage }) => damage).sort()).toEqual([5, 5, 7, 7, 7]);
    expect(readCatalogUnit(MIXED)).toMatchObject({ techBase: 'MIXED' });
  });
});
