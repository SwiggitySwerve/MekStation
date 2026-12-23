/**
 * Store edits on upgraded pre-Phase-2 infantry saves. The other backward
 * compatibility cases are in the engine's `legacyInfantryBackcompat.test.ts`.
 */

import { createInfantryStore } from '@/stores/useInfantryStore';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  loadCatalogDoc,
  openFromContract,
  savePortable,
  buildPrePhase2PortableDoc,
} from '@/utils/construction/infantry/__tests__/infantryContract.test-helpers';

describe('legacy pre-Phase-2 portable infantry backward compatibility', () => {
  describe('deliberately changed or cleared legacy edits are preserved', () => {
    it('preserves deliberate augmentation clear without leaking stale prosthetics on re-enable', () => {
      const source = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const legacyUnaug = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.isAugmented = false;
          editor.augmentationType = undefined;
        },
      });

      const reopened = openFromContract(legacyUnaug);
      expect(reopened.isAugmented).toBe(false);
      expect(reopened.augmentationType).toBeUndefined();
      expect(reopened.prostheticEnhancements).toBeUndefined();
      expect(reopened.prostheticEnhancementCounts).toBeUndefined();
      expect(reopened.armorKitName).toBe('Word of Blake Infantry Kit');
      expect(reopened.damageDivisor).toBe(2);
      expect(reopened.hasAntiMechTraining).toBe(true);

      // Re-enabling a different augmentation later must NOT resurrect old prosthetics.
      const store = createInfantryStore(reopened);
      store.getState().setAugmented(true, 'dermal_armor');
      expect(store.getState().prostheticEnhancements).toBeUndefined();
      const resaved = savePortable(store.getState());
      expect(resaved.augmentations).toEqual(['dermal_armor']);
      expect(resaved.prostheticEnhancements).toBeUndefined();
      expect(resaved.prostheticEnhancementCounts).toBeUndefined();
    });
  });

  describe('repeated save/edit/reopen cycles stay idempotent and never resurrect deletions', () => {
    it('keeps kit, specialization, AntiMekGear, augmentations, artillery, and beast deletions cleared after upgrade', () => {
      // 1. Divisor-1 kit: legacy reopen -> resave -> reopen -> clear kit -> resave -> reopen
      const banditLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('bandit-motorized-point-rifle.json'),
      );
      const banditPass1 = savePortable(openFromContract(banditLegacy), 'b-1');
      expect(banditPass1.armorKit).toBe('Clothing, Leather/Synthetic Hide');
      const banditPass2 = savePortable(openFromContract(banditPass1), 'b-1');
      expect(banditPass2).toEqual(banditPass1);

      const banditStore = createInfantryStore(openFromContract(banditPass2));
      banditStore.getState().setArmorKit(InfantryArmorKit.NONE);
      const banditCleared = savePortable(banditStore.getState(), 'b-2');
      const banditReopened = openFromContract(banditCleared);
      expect(banditReopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(banditReopened.armorKitName).toBeUndefined();
      expect(banditReopened.mountedInstallations).toEqual([]);

      // 2. Specialization + Sneak Suit: clear both after upgrade, keep Demolition Charge
      const commandoLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('commando-battlefield-infiltration-units.json'),
      );
      const commandoUpgraded = savePortable(
        openFromContract(commandoLegacy),
        'c-1',
      );
      expect(commandoUpgraded.specializations).toBe(2);
      expect(commandoUpgraded.armorKit).toBe('Sneak Suit (Camo/IR/ECM)');
      const commandoStore = createInfantryStore(
        openFromContract(commandoUpgraded),
      );
      commandoStore.getState().setSpecialization(InfantrySpecialization.NONE);
      commandoStore.getState().setArmorKit(InfantryArmorKit.NONE);
      const commandoCleared = savePortable(commandoStore.getState(), 'c-2');
      const commandoReopened = openFromContract(commandoCleared);
      expect(commandoReopened.specialization).toBe(InfantrySpecialization.NONE);
      expect(commandoReopened.specializationMask).toBe(0);
      expect(commandoReopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(commandoReopened.mountedInstallations?.map((m) => m.name)).toEqual(
        ['Demolition Charge'],
      );

      // 3. AntiMekGear + Augmentations: clear both after upgrade, keep WoB kit
      const zombieLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('manei-domini-attack-squad-tau-zombie.json'),
      );
      const zombieUpgraded = savePortable(
        openFromContract(zombieLegacy),
        'z-1',
      );
      expect(
        (zombieUpgraded.equipment ?? []).some((e) => e.name === 'AntiMekGear'),
      ).toBe(true);
      const zombieStore = createInfantryStore(openFromContract(zombieUpgraded));
      zombieStore.getState().setAntiMechTraining(false);
      zombieStore.getState().setAugmented(false);
      const zombieCleared = savePortable(zombieStore.getState(), 'z-2');
      const zombieReopened = openFromContract(zombieCleared);
      expect(zombieReopened.hasAntiMechTraining).toBe(false);
      expect(zombieReopened.isAugmented).toBe(false);
      expect(zombieReopened.prostheticEnhancements).toBeUndefined();
      expect(
        zombieReopened.mountedInstallations?.some(
          (m) => m.name === 'AntiMekGear',
        ),
      ).toBe(false);
      expect(zombieReopened.armorKitName).toBe('Word of Blake Infantry Kit');

      // 4. Non-catalog field artillery: remove CLArrowIV after upgrade -> stays gone with ammo
      const arrowLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('clan-field-artillery-arrow-iv.json'),
      );
      const arrowUpgraded = savePortable(openFromContract(arrowLegacy), 'a-1');
      expect(
        (arrowUpgraded.equipment ?? []).some((e) => e.name === 'CLArrowIV'),
      ).toBe(true);
      const arrowStore = createInfantryStore(openFromContract(arrowUpgraded));
      const arrowRow = arrowStore
        .getState()
        .mountedInstallations?.find((m) => m.name === 'CLArrowIV');
      expect(arrowRow).toBeDefined();
      arrowStore.getState().removeMountedInstallation(arrowRow!.id);
      const arrowCleared = savePortable(arrowStore.getState(), 'a-2');
      const arrowReopened = openFromContract(arrowCleared);
      expect(arrowReopened.fieldGuns).toEqual([]);
      expect(
        arrowReopened.mountedInstallations?.filter(
          (m) => m.location === 'FIELD_GUNS',
        ),
      ).toEqual([]);

      // 5. Beast mount: remove Beast:Hipposaur after upgrade -> stays Leg with SCUBA cleared
      const hippoLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('beast-infantry-hipposaur-auto-rifle-auto-cannon.json'),
      );
      const hippoUpgraded = savePortable(openFromContract(hippoLegacy), 'h-1');
      expect(hippoUpgraded.beastMount).toBe('Beast:Hipposaur');
      const hippoStore = createInfantryStore(openFromContract(hippoUpgraded));
      hippoStore.getState().setBeastMount(undefined);
      const hippoCleared = savePortable(hippoStore.getState(), 'h-2');
      const hippoReopened = openFromContract(hippoCleared);
      expect(hippoReopened.beastMount).toBeUndefined();
      expect(hippoReopened.motiveDeclaration).toBe('Leg');
      expect(hippoReopened.specializationMask).toBe(0);
      expect(hippoReopened.armorKitName).toBe('Environment Suit, Hostile');
    });
  });
});
