/**
 * The battle armor store keeps good state when given invalid values. Sections 1-3
 * and the pinned references are in the engine's `suitErrorsConsistency.test.ts`.
 */

import { createNewBattleArmorStore } from '@/stores/useBattleArmorStore';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

describe('Section 4: useBattleArmorStore prevents invalid calls from corrupting good state', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('ignores zero, non-finite, negative, and overflow setWeightPerTrooper calls without corrupting good state or masquerading as zero', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Store Guard BA',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    // IS Light biped Jump 3 (100 + 75) + 5 pts IS Standard armor (250) + 2 Battle Claws (30) = 455 kg
    expect(store.getState().weightPerTrooper).toBe(455);
    expect(store.getState().isModified).toBe(false);

    for (const badMass of [
      0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -50,
      Number.MAX_VALUE,
    ]) {
      store.getState().setWeightPerTrooper(badMass);
      expect(store.getState().weightPerTrooper).toBe(455);
      expect(store.getState().isModified).toBe(false);
    }

    // Valid edits continue to preserve exact measured kg.
    store.getState().setWeightPerTrooper(754);
    expect(store.getState().weightPerTrooper).toBe(754);
    expect(store.getState().isModified).toBe(true);

    store.getState().setWeightPerTrooper(755);
    expect(store.getState().weightPerTrooper).toBe(755);
  });

  it('ignores unknown setWeightClass calls without throwing or corrupting good state', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Store Guard BA',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    expect(() =>
      store
        .getState()
        .setWeightClass('Unknown' as unknown as BattleArmorWeightClass),
    ).not.toThrow();
    expect(store.getState().weightClass).toBe(BattleArmorWeightClass.LIGHT);
    expect(store.getState().weightPerTrooper).toBe(455);
    expect(store.getState().isModified).toBe(false);
  });

  it('ignores non-finite numeric calls across movement, armor, squad size, and turret setters', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Store Guard BA',
      weightClass: BattleArmorWeightClass.MEDIUM,
      squadSize: 4,
    });
    const before = {
      squadSize: store.getState().squadSize,
      armorPerTrooper: store.getState().armorPerTrooper,
      groundMP: store.getState().groundMP,
      jumpMP: store.getState().jumpMP,
      umuMP: store.getState().umuMP,
      turretSize: store.getState().turretSize,
      bvFinal: store.getState().bvBreakdown?.final,
    };

    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      store.getState().setSquadSize(bad);
      store.getState().setArmorPerTrooper(bad);
      store.getState().setGroundMP(bad);
      store.getState().setJumpMP(bad);
      store.getState().setUmuMP(bad);
      store.getState().setTurretSize(bad);
    }

    const after = store.getState();
    expect(after.squadSize).toBe(before.squadSize);
    expect(after.armorPerTrooper).toBe(before.armorPerTrooper);
    expect(after.groundMP).toBe(before.groundMP);
    expect(after.jumpMP).toBe(before.jumpMP);
    expect(after.umuMP).toBe(before.umuMP);
    expect(after.turretSize).toBe(before.turretSize);
    expect(after.bvBreakdown?.final).toBe(before.bvFinal);
    expect(after.isModified).toBe(false);
  });
});
