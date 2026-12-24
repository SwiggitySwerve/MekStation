/**
 * Inside its minimum range a Thunderbolt does half damage and an Extended LRM
 * launcher rolls for half its missiles (MegaMek 48fcb2f64a1b
 * TWRulesWeapons.java:88-94,206-214, LRMHandler.java:362-371).
 */
import { GameEventType, type IDamageAppliedPayload } from '@/types/gameplay';
import { expectedDamage } from '@/utils/gameplay/damage/expectedDamage';

import { catalogBattle } from './catalogBattle';

const GALLANT = 'battlemechs/5-civil-war/standard/Gallant GLT-8-0';
const SALAMANDER = 'battlemechs/6-dark-age/experimental/Salamander PPR-7T';

/** Fire one launcher; the attack and cluster dice are all sixes. */
function damageAt(file: string, name: string, distance: number) {
  const battle = catalogBattle(file, distance);
  const weapon = battle.attacker.weapons.find((each) => each.name === name)!;
  const { events } = battle.fire([weapon.id], [6, 6, 6, 6]);
  return {
    weapon,
    dealt: events
      .filter((event) => event.type === GameEventType.DamageApplied)
      .reduce(
        (sum, { payload }) => sum + (payload as IDamageAppliedPayload).damage,
        0,
      ),
  };
}

describe.each([
  // weapon, hexes inside (the minimum itself), hexes outside, damage there
  [GALLANT, 'Thunderbolt 10', 5, 6, 5, 10],
  [SALAMANDER, 'Extended LRM 10', 10, 11, 5, 10],
  [SALAMANDER, 'Extended LRM 15', 10, 11, 8, 15],
])('%s: %s', (file, name, inside, outside, halved, full) => {
  it(`does ${halved} at ${inside} hexes and ${full} at ${outside}`, () => {
    expect(damageAt(file, name, inside).dealt).toBe(halved);
    expect(damageAt(file, name, outside).dealt).toBe(full);
  });

  it('expects the same in a preview', () => {
    const { weapon } = damageAt(file, name, outside);
    const near = expectedDamage(weapon, 1, { range: inside });
    const far = expectedDamage(weapon, 1, { range: outside });
    expect(near / far).toBeLessThan(0.6);
    expect(near / far).toBeGreaterThan(0.4);
  });
});
