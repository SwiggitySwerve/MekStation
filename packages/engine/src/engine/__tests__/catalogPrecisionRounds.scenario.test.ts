/**
 * Precision rounds in a player's battle (MegaMek 48fcb2f64a1b
 * AmmoType.java:1108-1118 for the rounds, ComputeTargetToHitMods.java:266-273
 * for what they do), mounted on an Atlas.
 */
import {
  GameEventType,
  MovementType,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
} from '@/types/gameplay';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { catalogBattle, changeUnit, readCatalogUnit } from './catalogBattle';
import { of } from './catalogSupport.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** An Atlas with this autocannon and one precision bin in its right torso. */
function atlasWith(size: number, slots: number) {
  const base = readCatalogUnit(ATLAS);
  return {
    ...base,
    equipment: [
      ...(base.equipment as { id: string }[]).filter(
        ({ id }) => id !== 'ac-20',
      ),
      { id: `ac-${size}`, location: 'RIGHT_TORSO' },
    ],
    criticalSlots: {
      ...base.criticalSlots,
      RIGHT_TORSO: [
        ...Array<string>(slots).fill(`Autocannon/${size}`),
        `IS Precision Ammo AC/${size}`,
        `IS Precision Ammo AC/${size}`,
      ].slice(0, 12),
    },
  };
}

// Size, slots, damage, shots per ton, MegaMek 0.51.01.17's BV for the 'Mech.
describe.each([
  [2, 1, 2, 27, 1734],
  [5, 4, 5, 12, 1775],
  [10, 7, 10, 6, 1840],
  [20, 10, 20, 3, 1897],
])('AC/%i precision rounds', (size, slots, damage, shots, bv) => {
  it('feed the gun, ease a shot at a moving target and hit as usual', () => {
    const battle = catalogBattle(atlasWith(size, slots), 6);
    const gun = battle.attacker.weapons.find(({ id }) =>
      id.includes(`-ac-${size}-`),
    )!;
    const bin = () =>
      Object.values(
        battle.session.getSession().currentState.units.attacker.ammoState!,
      ).find(({ binId }) => binId.includes(`ac-${size}-precision-ammo`))!;
    expect(bin().maxRounds).toBe(shots);
    const { events } = battle.fire([gun.id], [6, 6, 3, 4]);
    expect(
      of<IAttackResolvedPayload>(events, GameEventType.AttackResolved),
    ).toMatchObject([{ hit: true, damage }]);
    expect(bin().remainingRounds).toBe(shots - 1);
  });

  it("gives its 'Mech MegaMek's Battle Value", () => {
    expect(calculateUnitBV(atlasWith(size, slots))).toBe(bv);
  });
});

it('takes up to 2 off what the target moved', () => {
  const battle = catalogBattle(atlasWith(5, 4), 6);
  // As a run of seven hexes leaves it: +3 to hit.
  changeUnit(battle.session, 'target', () => ({
    movementThisTurn: MovementType.Run,
    hexesMovedThisTurn: 7,
  }));
  const { id } = battle.attacker.weapons.find((gun) =>
    gun.id.includes('-ac-5-'),
  )!;
  const [{ weaponAttacks }] = of<IAttackDeclaredPayload>(
    battle.fire([id], [6, 6, 3, 4]).events,
    GameEventType.AttackDeclared,
  );
  const lines = weaponAttacks![0].modifiers!;
  expect(lines).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ source: 'target_movement', value: 3 }),
      expect.objectContaining({ name: 'Precision Ammunition', value: -2 }),
    ]),
  );
});
