/**
 * Phase 2.1 independent examples: armor, internal structure and overflow.
 *
 * Expected values are worked by hand from the pinned MegaMek reference
 * (config/reference-policy/derivation.json goalPins.megamek =
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587). A published tabletop page was
 * not verified for these examples, so each rule cites the pinned source:
 *
 * - Armor absorbs first, the remainder goes to internal structure, and once
 *   structure is gone the remainder moves to the transfer location:
 *   megamek/src/megamek/server/totalWarfare/TWDamageManager.java:964
 *   (applyEntityArmorDamage), :972-1000 (internal structure absorbs),
 *   :1100-1102 (structure gone -> getTransferLocation), :1295-1296
 *   (remaining damage loops to the next location).
 * - Armor read for a hit uses the hit's rear flag:
 *   megamek/src/megamek/common/units/Entity.java:4507-4509.
 * - Transfer locations keep the rear flag (arm/leg -> side torso,
 *   side torso -> centre torso):
 *   megamek/src/megamek/common/units/Mek.java:3153-3175.
 * - Losing a side torso also loses the arm on that side:
 *   megamek/src/megamek/common/units/Mek.java:3179-3185, applied by
 *   megamek/src/megamek/common/units/Entity.java:13946-13947.
 * - A head hit on a Mek without a torso cockpit wounds the pilot once:
 *   TWDamageManager.java:771-773 and :1228-1236.
 *
 * States are built explicitly so the internal-structure table is a
 * controlled input rather than a second rule under test.
 */

import type { CombatLocationValues } from '@/types/gameplay';

import type { IUnitDamageState, RearArmorLocation } from '../types';

import { applyDamageWithTransfer } from '../location';
import { resolveDamage } from '../resolve';

const ZERO: CombatLocationValues = {
  head: 0,
  center_torso: 0,
  center_torso_rear: 0,
  left_torso: 0,
  left_torso_rear: 0,
  right_torso: 0,
  right_torso_rear: 0,
  left_arm: 0,
  right_arm: 0,
  left_leg: 0,
  right_leg: 0,
};

function damageState(
  armor: Partial<CombatLocationValues>,
  rearArmor: Partial<Record<RearArmorLocation, number>>,
  structure: Partial<CombatLocationValues>,
): IUnitDamageState {
  return {
    armor: { ...ZERO, ...armor },
    rearArmor: {
      center_torso: 0,
      left_torso: 0,
      right_torso: 0,
      ...rearArmor,
    },
    structure: { ...ZERO, ...structure },
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
  };
}

/** Right arm 5 armor / 8 structure; right torso 10 armor / 12 structure. */
function armAndTorso(): IUnitDamageState {
  return damageState(
    { right_arm: 5, right_torso: 10, center_torso: 20 },
    {},
    { right_arm: 8, right_torso: 12, center_torso: 16 },
  );
}

describe('Phase 2.1 combat: armor and internal structure (MegaMek 48fcb2f64)', () => {
  it('edge: damage equal to armor stops at armor and leaves structure intact', () => {
    const { state, results } = applyDamageWithTransfer(
      armAndTorso(),
      'right_arm',
      5,
    );

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      armorDamage: 5,
      structureDamage: 0,
      armorRemaining: 0,
      structureRemaining: 8,
      destroyed: false,
      transferredDamage: 0,
    });
    expect(state.destroyedLocations).toEqual([]);
  });

  it('one point past armor reaches internal structure without destroying it', () => {
    const { state, results } = applyDamageWithTransfer(
      armAndTorso(),
      'right_arm',
      6,
    );

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      armorDamage: 5,
      structureDamage: 1,
      structureRemaining: 7,
      destroyed: false,
      transferredDamage: 0,
    });
    expect(state.structure.right_arm).toBe(7);
  });

  it('control: damage equal to armor plus structure destroys the arm with nothing to transfer', () => {
    const { state, results } = applyDamageWithTransfer(
      armAndTorso(),
      'right_arm',
      13,
    );

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      armorDamage: 5,
      structureDamage: 8,
      destroyed: true,
      transferredDamage: 0,
    });
    expect(state.destroyedLocations).toEqual(['right_arm']);
    expect(state.armor.right_torso).toBe(10);
  });

  it('overflow from a destroyed arm moves to the side torso armor first', () => {
    // 20 damage: 5 arm armor + 8 arm structure, 7 transfers to the right
    // torso, whose 10 front armor absorbs all of it.
    const { state, results } = applyDamageWithTransfer(
      armAndTorso(),
      'right_arm',
      20,
    );

    expect(results.map((r) => r.location)).toEqual([
      'right_arm',
      'right_torso',
    ]);
    expect(results[0]).toMatchObject({
      destroyed: true,
      transferredDamage: 7,
      transferLocation: 'right_torso',
    });
    expect(results[1]).toMatchObject({
      damage: 7,
      armorDamage: 7,
      structureDamage: 0,
      armorRemaining: 3,
    });
    expect(state.structure.right_torso).toBe(12);
  });

  it('a destroyed side torso takes its arm and passes the rest to the centre torso', () => {
    // Left torso 0 armor / 3 structure; 5 damage destroys it, 2 transfers.
    const start = damageState(
      { left_arm: 4, center_torso: 20 },
      {},
      { left_torso: 3, left_arm: 6, center_torso: 16 },
    );

    const { state, results } = applyDamageWithTransfer(start, 'left_torso', 5);

    expect(results.map((r) => r.location)).toEqual([
      'left_torso',
      'center_torso',
    ]);
    expect(results[0]).toMatchObject({
      structureDamage: 3,
      destroyed: true,
      transferredDamage: 2,
    });
    expect(state.destroyedLocations).toEqual(
      expect.arrayContaining(['left_torso', 'left_arm']),
    );
    expect(state.armor.center_torso).toBe(18);
  });

  it('rear side-torso overflow keeps the rear flag and lands on the centre torso rear armor', () => {
    // Left torso rear 2 armor, shared left torso structure 3. 9 damage:
    // 2 rear armor + 3 structure, 4 transfers to the CT *rear* (Mek.java:3155-3159
    // keeps hit.isRear(); Entity.java:4507-4509 reads rear armor). CT rear
    // armor 4 absorbs all 4; CT front armor stays 10.
    const start = damageState(
      { center_torso: 10 },
      { left_torso: 2, center_torso: 4 },
      { left_torso: 3, center_torso: 16 },
    );

    const { state, results } = applyDamageWithTransfer(
      start,
      'left_torso_rear',
      9,
    );

    expect(results[0]).toMatchObject({
      armorDamage: 2,
      structureDamage: 3,
      destroyed: true,
      transferredDamage: 4,
      transferLocation: 'center_torso_rear',
    });
    expect(state.rearArmor.center_torso).toBe(0);
    expect(state.armor.center_torso).toBe(10);
  });
});

describe('Phase 2.1 combat: head hits wound the pilot (MegaMek 48fcb2f64)', () => {
  const sixes = () => 6;

  it('one point of damage to the head inflicts exactly one pilot wound', () => {
    const start = damageState({ head: 9 }, {}, { head: 3 });

    const { state, result } = resolveDamage(start, 'head', 1, sixes, {
      rollCriticalHits: false,
    });

    expect(result.pilotDamage?.woundsInflicted).toBe(1);
    expect(state.pilotWounds).toBe(1);
  });

  it('control: the same damage to the centre torso does not wound the pilot', () => {
    const start = damageState({ center_torso: 9 }, {}, { center_torso: 3 });

    const { state, result } = resolveDamage(start, 'center_torso', 1, sixes, {
      rollCriticalHits: false,
    });

    expect(result.pilotDamage).toBeUndefined();
    expect(state.pilotWounds).toBe(0);
  });
});
