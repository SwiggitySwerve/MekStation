/**
 * Damage to an aircraft (MegaMek 48fcb2f64, TWDamageManager.java:1501-1642,
 * TWGameManager.java:23091-23133).
 */
import { AerospaceArc } from '../../../../types/unit/AerospaceInterfaces';
import { aerospaceResolveDamage } from '../damage';
import { AerospaceEventType } from '../events';
import { AerospaceAttackDirection, createAerospaceCombatState } from '../state';

const fighter = (nose: number, si = 6) => ({
  ...createAerospaceCombatState({
    maxSI: si,
    armorByArc: { nose: 40, leftWing: 15, rightWing: 15, aft: 10 },
    heatSinks: 10,
    fuelPoints: 20,
    safeThrust: 6,
    maxThrust: 9,
  }),
  armorByArc: { nose, leftWing: 15, rightWing: 15, aft: 10 },
});

/** A hit on the nose at location 8, whose critical strikes fire control. */
function hit(
  state: ReturnType<typeof fighter>,
  damage: number,
  options: { readonly luckyHit?: boolean; readonly dice?: number[] } = {},
) {
  const faces = [...(options.dice ?? [])];
  const result = aerospaceResolveDamage({
    unitId: 'asf-1',
    state,
    arc: AerospaceArc.NOSE,
    damage,
    luckyHit: options.luckyHit,
    location: { direction: AerospaceAttackDirection.FRONT, total: 8 },
    diceRoller: () => {
      const face = faces.shift();
      if (face === undefined) throw new Error('The test ran out of dice');
      return face;
    },
  });
  expect(faces).toEqual([]);
  return result;
}

it('stops at the armor and rolls for nothing up to the threshold', () => {
  const { state, armorAbsorbed, siLost, criticals } = hit(fighter(40), 4);
  expect(state.armorByArc.nose).toBe(36);
  expect([armorAbsorbed, siLost, criticals.length]).toEqual([4, 0, 0]);
});

it.each([
  [20, 10, 20],
  // One point is halved and rounded up.
  [1, 1, 1],
  [9, 5, 9],
])(
  'takes half of %i past the armor off the structure',
  (damage, lost, rest) => {
    // The threshold of 4 calls for a critical of its own.
    const dice = lost > 4 ? [1, 1, 1, 1] : [1, 1];
    const { state, events } = hit(fighter(0, 15), damage, { dice });
    expect(state.currentSI).toBe(15 - lost);
    expect(state.armorByArc).toEqual({
      nose: 0,
      leftWing: 15,
      rightWing: 15,
      aft: 10,
    });
    expect(events).toEqual([
      expect.objectContaining({ damageApplied: lost, halvedFrom: rest }),
    ]);
  },
);

it('rolls for a critical above a tenth of the full armor', () => {
  // The nose was built with 40: 5 is above its threshold, however worn it is.
  expect(hit(fighter(10), 5, { dice: [4, 4] }).state.fcsHits).toBe(1);
  expect(hit(fighter(10), 4).criticals).toEqual([]);
});

it('rolls after a 12 to hit, and once more for each other cause', () => {
  expect(hit(fighter(40), 1, { luckyHit: true, dice: [4, 4] }).state).toEqual(
    expect.objectContaining({ fcsHits: 1 }),
  );
  const all = hit(fighter(0, 15), 20, {
    luckyHit: true,
    dice: [4, 4, 1, 1, 6, 6],
  });
  expect(all.criticals.map(({ rollTotal }) => rollTotal)).toEqual([8, 2, 12]);
  expect(all.state.fcsHits).toBe(2);
});

it('destroys the aircraft without its structure', () => {
  const { state, destroyedThisHit, events } = hit(fighter(0, 5), 10);
  expect(state).toMatchObject({ destroyed: true, currentSI: 0 });
  expect(destroyedThisHit).toBe(true);
  expect(events.at(-1)).toMatchObject({
    type: AerospaceEventType.UNIT_DESTROYED,
    cause: 'si_zero',
  });
});
