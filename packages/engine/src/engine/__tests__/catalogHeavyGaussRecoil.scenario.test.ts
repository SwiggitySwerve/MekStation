/**
 * A 'Mech that moved and then fires a heavy Gauss rifle makes a piloting roll,
 * hit or miss (MegaMek 48fcb2f64a1b HGRHandler.java:76-99,
 * TWRulesWeapons.java:195-200).
 */
import {
  GameEventType,
  TerrainType,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

/** 90 tons with a heavy Gauss rifle and an ordinary Gauss rifle. */
const HIGHLANDER = 'battlemechs/4-clan-invasion/advanced/Highlander HGN-694';

/** At 8 hexes the Highlander walks to get there; at 10 it stands where it deployed. */
function recoilRolls(distance: number, gun: string, attackDie: number) {
  const battle = catalogBattle(HIGHLANDER, distance);
  const weapon = battle.attacker.weapons.find(({ name }) => name === gun)!;
  const { events } = battle.fire([weapon.id], [attackDie, attackDie]);
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map(({ payload }) => payload as IPSRTriggeredPayload)
    .filter(({ unitId }) => unitId === battle.attacker.id);
}

describe('firing a heavy Gauss rifle', () => {
  it.each([
    ['a hit', 6],
    ['a miss', 1],
  ])('rolls at -1 for an assault Mech that moved: %s', (_, die) => {
    expect(recoilRolls(8, 'Heavy Gauss Rifle', die)).toEqual([
      expect.objectContaining({
        reasonCode: 'heavy_gauss_recoil',
        additionalModifier: -1,
      }),
    ]);
  });

  it('rolls when the shot is at the woods ahead', () => {
    const battle = catalogBattle(HIGHLANDER, 8);
    const { session, attacker } = battle;
    const { position } = session.getSession().currentState.units[attacker.id];
    const hex = { q: position.q, r: position.r - 4 };
    const { hexes } = session.getGrid();
    const key = `${hex.q},${hex.r}`;
    hexes.set(key, { ...hexes.get(key)!, terrain: TerrainType.HeavyWoods });
    session.applyHexAttack({
      attackerId: attacker.id,
      hex,
      targetKind: 'woods',
      weaponIds: attacker.weapons
        .filter(({ name }) => name === 'Heavy Gauss Rifle')
        .map(({ id }) => id),
    });
    session.advancePhase();
    expect(
      session
        .getSession()
        .events.filter(({ type }) => type === GameEventType.PSRTriggered)
        .map(({ payload }) => (payload as IPSRTriggeredPayload).reasonCode),
    ).toContain('heavy_gauss_recoil');
  });

  it('asks nothing of a Mech that stood still', () => {
    expect(recoilRolls(10, 'Heavy Gauss Rifle', 6)).toEqual([]);
  });

  it('asks nothing for an ordinary Gauss rifle', () => {
    expect(recoilRolls(8, 'Gauss Rifle', 6)).toEqual([]);
  });
});
