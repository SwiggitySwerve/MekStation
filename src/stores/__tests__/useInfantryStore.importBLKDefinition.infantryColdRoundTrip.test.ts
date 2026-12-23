import {
  loadCatalogDoc,
  openFromContract,
  detach,
  exportBlkOrThrow,
  parseBlkOrThrow,
  trooperLines,
  importBlkOrThrow,
} from '@/services/units/__tests__/infantryBlkRoundTrip.test-helpers';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { computeInfantryStateBV } from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';

describe('Infantry cold BLK import, detached edits, motion identity, and custom mounts', () => {
  describe('Gap 1: custom divisor and kit BV across cold BLK import and detached divisor edits', () => {
    it('preserves exact BV (139) and omits bogus armorKit "None" on cold BLK re-import after setDamageDivisor(3)', async () => {
      const aaDoc = loadCatalogDoc(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const store = createInfantryStore(detach(openFromContract(aaDoc), false));
      store.getState().setDamageDivisor(3);
      expect(store.getState().bvBreakdown?.final).toBe(139);

      const blk = exportBlkOrThrow(detach(store.getState(), true));
      const reimported = await importBlkOrThrow(blk);
      expect(reimported.armorKit).toBeUndefined();
      expect(reimported.customArmorDamageDivisor).toBe(3);
      expect(reimported.damageDivisor).toBe(3);
      expect(calculateUnitBV(reimported)).toBe(139);

      const reopened = openFromContract(reimported);
      expect(reopened.damageDivisor).toBe(3);
      expect(reopened.customArmorDamageDivisor).toBe(3);
      expect(computeInfantryStateBV(reopened).final).toBe(139);

      const reExported = parseBlkOrThrow(exportBlkOrThrow(detach(reopened)));
      expect(reExported.armorKit).toBeUndefined();
      expect(reExported.rawTags['armordivisor']).toBe('3');
    });

    it('applies setDamageDivisor(3) on an unarmored detached unit and setDamageDivisor(1) on an armored unit without wiping or inventing kits', async () => {
      const footDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const store = createInfantryStore(
        detach(openFromContract(footDoc), false),
      );
      store.getState().setArmorKit(InfantryArmorKit.NONE);
      const unarmoredBV = store.getState().bvBreakdown!.final;

      store.getState().setDamageDivisor(3);
      const customDivBV = store.getState().bvBreakdown!.final;
      expect(store.getState().damageDivisor).toBe(3);
      expect(store.getState().customArmorDamageDivisor).toBe(3);
      expect(customDivBV).toBeGreaterThan(unarmoredBV);

      const blk = exportBlkOrThrow(detach(store.getState(), true));
      const reimported = await importBlkOrThrow(blk);
      expect(reimported.armorKit).toBeUndefined();
      expect(reimported.customArmorDamageDivisor).toBe(3);
      expect(calculateUnitBV(reimported)).toBe(customDivBV);
      expect(computeInfantryStateBV(openFromContract(reimported)).final).toBe(
        customDivBV,
      );

      // Clearing divisor back to 1 on an armored unit without flags must not invent Generic Infantry Kit
      store.getState().setArmorKit(InfantryArmorKit.CLAN);
      store.getState().setDamageDivisor(1);
      const resetState = store.getState();
      expect(resetState.damageDivisor).toBe(1);
      expect(resetState.armorKitName).toBeUndefined();
      const resetBlk = exportBlkOrThrow(detach(resetState, true));
      const resetParsed = parseBlkOrThrow(resetBlk);
      expect(resetParsed.armorKit).toBeUndefined();
      expect(trooperLines(resetParsed)).not.toContain('Generic Infantry Kit');
      expect(resetParsed.rawTags['armordivisor']).toBeUndefined();
      expect(calculateUnitBV(await importBlkOrThrow(resetBlk))).toBe(
        resetState.bvBreakdown!.final,
      );
    });
  });

  describe('Gap 2: detached augmentation, beast mount, and armor kit edits preserve kits and exact divisors', () => {
    it('preserves Word of Blake Infantry Kit and exact divisor/BV on detached Tau Zombie setAugmented(false) and re-enable', async () => {
      const zombieDoc = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const detachedStore = createInfantryStore(
        detach(openFromContract(zombieDoc), false),
      );

      // Detached setAugmented(false): WoB kit (divisor 2) must stay intact (not stripped to 1)
      detachedStore.getState().setAugmented(false);
      const unaugState = detachedStore.getState();
      expect(unaugState.damageDivisor).toBe(2);
      expect(unaugState.armorKitName).toBe('Word of Blake Infantry Kit');
      expect(
        unaugState.mountedInstallations?.some(
          (m) => m.name === 'Word of Blake Infantry Kit',
        ),
      ).toBe(true);

      const unaugBlk = exportBlkOrThrow(detach(unaugState, true));
      const unaugParsed = parseBlkOrThrow(unaugBlk);
      expect(trooperLines(unaugParsed)).toContain('Word of Blake Infantry Kit');
      expect(trooperLines(unaugParsed)).toContain('AntiMekGear');
      expect(unaugParsed.rawTags['armordivisor']).toBeUndefined();
      const unaugReimported = await importBlkOrThrow(unaugBlk);
      expect(unaugReimported.damageDivisor).toBe(2);
      expect(calculateUnitBV(unaugReimported)).toBe(
        unaugState.bvBreakdown!.final,
      );

      // Re-enabling dermal_armor on detached store restores divisor 3 (2 + 1) while keeping kit
      detachedStore.getState().setAugmented(true, 'dermal_armor');
      const reAugState = detachedStore.getState();
      expect(reAugState.damageDivisor).toBe(3);
      expect(reAugState.armorKitName).toBe('Word of Blake Infantry Kit');
      const reAugBlk = exportBlkOrThrow(detach(reAugState, true));
      const reAugReimported = await importBlkOrThrow(reAugBlk);
      expect(reAugReimported.damageDivisor).toBe(3);
      expect(calculateUnitBV(reAugReimported)).toBe(
        reAugState.bvBreakdown!.final,
      );

      // Detached setArmorKit(CLAN) while dermal_armor is active derives divisor 3 (2 + 1), not 1
      detachedStore.getState().setArmorKit(InfantryArmorKit.CLAN);
      expect(detachedStore.getState().damageDivisor).toBe(3);
      expect(detachedStore.getState().armorKitName).toBe(
        'Clan Armor Kit (All)',
      );

      // Attached store: setAugmented(false) followed by explicit setDamageDivisor(3) must not be blocked by librarySource diff
      const attachedStore = createInfantryStore(openFromContract(zombieDoc));
      attachedStore.getState().setAugmented(false);
      attachedStore.getState().setDamageDivisor(3);
      expect(attachedStore.getState().damageDivisor).toBe(3);
      expect(attachedStore.getState().customArmorDamageDivisor).toBe(3);
      const customBlk = exportBlkOrThrow(attachedStore.getState());
      const customReimported = await importBlkOrThrow(customBlk);
      expect(customReimported.damageDivisor).toBe(3);
      expect(calculateUnitBV(customReimported)).toBe(
        attachedStore.getState().bvBreakdown!.final,
      );
    });

    it('preserves armor kit and computes exact mount divisor on detached setBeastMount add and clear', async () => {
      const baseDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const store = createInfantryStore(
        detach(openFromContract(baseDoc), false),
      );
      store.getState().setArmorKit(InfantryArmorKit.CLAN);
      expect(store.getState().damageDivisor).toBe(2);

      // Mounting Beast:Elephant (divisor 2) on Clan kit (divisor 2) -> total divisor 4, kit preserved
      store.getState().setBeastMount('Beast:Elephant');
      const mountedState = store.getState();
      expect(mountedState.damageDivisor).toBe(4);
      expect(mountedState.armorKitName).toBe('Clan Armor Kit (All)');
      const mountedBlk = exportBlkOrThrow(detach(mountedState, true));
      const mountedParsed = parseBlkOrThrow(mountedBlk);
      expect(mountedParsed.motionType).toBe('Beast:Elephant');
      expect(trooperLines(mountedParsed)).toContain('Clan Armor Kit (All)');
      expect(mountedParsed.rawTags['armordivisor']).toBeUndefined();
      const mountedReimported = await importBlkOrThrow(mountedBlk);
      expect(mountedReimported.damageDivisor).toBe(4);
      expect(calculateUnitBV(mountedReimported)).toBe(
        mountedState.bvBreakdown!.final,
      );
      expect(
        computeInfantryCarryingWeightFromContract(mountedReimported),
      ).toEqual(computeInfantryCarryingWeightFromState(mountedState));

      // Clearing beast mount returns divisor to 2 while preserving Clan Armor Kit (All)
      store.getState().setBeastMount(undefined);
      const dismountedState = store.getState();
      expect(dismountedState.damageDivisor).toBe(2);
      expect(dismountedState.armorKitName).toBe('Clan Armor Kit (All)');
      const dismountedBlk = exportBlkOrThrow(detach(dismountedState, true));
      const dismountedReimported = await importBlkOrThrow(dismountedBlk);
      expect(dismountedReimported.damageDivisor).toBe(2);
      expect(calculateUnitBV(dismountedReimported)).toBe(
        dismountedState.bvBreakdown!.final,
      );
    });
  });

  describe('Gap 4: custom Beast:Custom:... mounts and editor-table secondary weapons', () => {
    it('round-trips valid Beast:Custom:... ground and submarine mounts through detached edits, BLK export, cold import, BV, and mass', async () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const landBeast = 'Beast:Custom:Raptor,LARGE,0.6,5,INF_LEG,1,1,1.5,0,0,0';
      const subBeast =
        'Beast:Custom:SeaWyrm,VERY_LARGE,6.0,4,SUBMARINE,2,1,2.0,99,1,60';

      // Ground custom beast mount
      const landStore = createInfantryStore(
        detach(openFromContract(baseFoot), false),
      );
      landStore.getState().setBeastMount(landBeast);
      const landState = landStore.getState();
      expect(landState.groundMP).toBe(5);
      expect(landState.damageDivisor).toBe(1.5);
      const landBV = landState.bvBreakdown!.final;
      const landWeight = computeInfantryCarryingWeightFromState(landState);
      expect(landWeight.available).toBe(true);

      const landBlk = exportBlkOrThrow(detach(landState, true));
      const landReimported = await importBlkOrThrow(landBlk);
      expect(landReimported.motionType).toBe('BEAST');
      expect(landReimported.beastMount).toBe(landBeast);
      expect(landReimported.damageDivisor).toBe(1.5);
      expect(calculateUnitBV(landReimported)).toBe(landBV);
      expect(computeInfantryCarryingWeightFromContract(landReimported)).toEqual(
        landWeight,
      );
      expect(
        computeInfantryStateBV(openFromContract(landReimported)).final,
      ).toBe(landBV);

      // Submarine custom beast mount sets SCUBA bit (4096), umuMP 4, groundMP 1, divisor 2.0
      const subStore = createInfantryStore(
        detach(openFromContract(baseFoot), false),
      );
      subStore.getState().setBeastMount(subBeast);
      const subState = subStore.getState();
      expect(subState.groundMP).toBe(1);
      expect(subState.umuMP).toBe(4);
      expect(subState.damageDivisor).toBe(2);
      expect((subState.specializationMask ?? 0) & 4096).toBe(4096);
      const subBV = subState.bvBreakdown!.final;
      const subWeight = computeInfantryCarryingWeightFromState(subState);

      const subBlk = exportBlkOrThrow(detach(subState, true));
      const subReimported = await importBlkOrThrow(subBlk);
      expect(subReimported.beastMount).toBe(subBeast);
      expect(calculateUnitBV(subReimported)).toBe(subBV);
      expect(computeInfantryCarryingWeightFromContract(subReimported)).toEqual(
        subWeight,
      );
    });
  });
});
