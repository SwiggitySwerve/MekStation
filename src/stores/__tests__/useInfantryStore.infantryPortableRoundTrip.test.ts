/**
 * Infantry store edits survive a portable save without librarySource. The
 * unedited round trips are in the engine's `infantryPortableRoundTrip.test.ts`.
 */

import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  loadCatalogDoc,
  openFromContract,
  saveAndStripWrappers,
} from '@/utils/construction/infantry/__tests__/infantryContract.test-helpers';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';

describe('infantry stock edits are not masked by source passthrough on portable reopen', () => {
  it('keeps the new suit properties through custom divisor edits and clears them with the kit', () => {
    const store = createInfantryStore(
      openFromContract(loadCatalogDoc('clan-foot-point-laser-marine.json')),
    );
    store.getState().setArmorKit(InfantryArmorKit.ENVIRONMENTAL);
    const lightSuit = saveAndStripWrappers(store.getState());
    expect(lightSuit.armorKit).toBe('Environment Suit, Light');
    expect(lightSuit.effectiveArmorFlags).toEqual([
      'encumberingarmor',
      'spacesuit',
    ]);
    store.getState().setDamageDivisor(3);
    const custom = saveAndStripWrappers(store.getState());
    expect(custom.armorKit).toBeUndefined();
    expect(custom.effectiveArmorFlags).toEqual(lightSuit.effectiveArmorFlags);
    store.getState().setArmorKit(InfantryArmorKit.NONE);
    expect(saveAndStripWrappers(store.getState()).effectiveArmorFlags).toEqual(
      [],
    );
  });

  it('persists specialization edits (clear and change) past wrapper stripping', () => {
    const doc = loadCatalogDoc('commando-battlefield-infiltration-units.json');
    const store = createInfantryStore(openFromContract(doc));

    store.getState().setSpecialization(InfantrySpecialization.NONE);
    const liveNoneBV = store.getState().bvBreakdown!.final;
    const liveNoneWeight = computeInfantryCarryingWeightFromState(
      store.getState(),
    );
    const portableNone = saveAndStripWrappers(store.getState());
    expect(portableNone.specializations).toBe(0);
    expect(calculateUnitBV(portableNone)).toBe(liveNoneBV);
    expect(computeInfantryCarryingWeightFromContract(portableNone)).toEqual(
      liveNoneWeight,
    );
    expect(computeInfantryStateBV(openFromContract(portableNone)).final).toBe(
      liveNoneBV,
    );

    store.getState().setSpecialization(InfantrySpecialization.MARINE);
    const liveMarineBV = store.getState().bvBreakdown!.final;
    const portableMarine = saveAndStripWrappers(store.getState());
    expect(portableMarine.specializations).toBe(64);
    expect(calculateUnitBV(portableMarine)).toBe(liveMarineBV);
    expect(computeInfantryStateBV(openFromContract(portableMarine)).final).toBe(
      liveMarineBV,
    );
  });

  it('persists Motorized SCUBA specialization coupling and motive switch past wrapper stripping', () => {
    const doc = loadCatalogDoc(
      'frogmen-blue-water-marine-response-teams-frogmen.json',
    );
    const store = createInfantryStore(openFromContract(doc));

    // Keeping Motorized SCUBA and adding Marine preserves SCUBA bit (4096 | 64)
    store.getState().setSpecialization(InfantrySpecialization.MARINE);
    const liveMarineBV = store.getState().bvBreakdown!.final;
    const liveMarineWeight = computeInfantryCarryingWeightFromState(
      store.getState(),
    );
    const portableMarine = saveAndStripWrappers(store.getState());
    expect(portableMarine.motiveType).toBe('Motorized SCUBA');
    expect(portableMarine.specializations).toBe(4096 | 64);
    expect(calculateUnitBV(portableMarine)).toBe(liveMarineBV);
    expect(computeInfantryCarryingWeightFromContract(portableMarine)).toEqual(
      liveMarineWeight,
    );

    // Switching motive away from Motorized SCUBA -> Foot drops SCUBA bit and UMU mass multiplier
    store.getState().setInfantryMotive(InfantryMotive.FOOT);
    const liveFootBV = store.getState().bvBreakdown!.final;
    const liveFootWeight = computeInfantryCarryingWeightFromState(
      store.getState(),
    );
    const portableFoot = saveAndStripWrappers(store.getState());
    expect(portableFoot.motiveType).toBe('Leg');
    expect(portableFoot.specializations).toBe(64);
    expect(calculateUnitBV(portableFoot)).toBe(liveFootBV);
    expect(computeInfantryCarryingWeightFromContract(portableFoot)).toEqual(
      liveFootWeight,
    );
  });

  it('persists armorKit edits (clear and replace) without stale source armorFlags or kit rows', () => {
    const doc = loadCatalogDoc('commando-battlefield-infiltration-units.json');
    const store = createInfantryStore(openFromContract(doc));

    store.getState().setArmorKit(InfantryArmorKit.NONE);
    const liveNoneBV = store.getState().bvBreakdown!.final;
    const portableNone = saveAndStripWrappers(store.getState());
    expect(portableNone.armorKit).toBeUndefined();
    expect(portableNone.armorFlags ?? []).toEqual([]);
    expect(portableNone.effectiveArmorFlags ?? []).toEqual([]);
    expect(
      (portableNone.equipment ?? []).some(
        (m) => m.location === 'TROOPERS' && /sneak suit/i.test(m.name ?? m.id),
      ),
    ).toBe(false);
    // Non-kit trooper equipment stays intact
    expect(
      (portableNone.equipment ?? []).some(
        (m) =>
          m.location === 'TROOPERS' &&
          /demolition charge/i.test(m.name ?? m.id),
      ),
    ).toBe(true);
    expect(calculateUnitBV(portableNone)).toBe(liveNoneBV);
    expect(computeInfantryStateBV(openFromContract(portableNone)).final).toBe(
      liveNoneBV,
    );

    store.getState().setArmorKit(InfantryArmorKit.SNEAK_CAMO);
    const liveCamoBV = store.getState().bvBreakdown!.final;
    const portableCamo = saveAndStripWrappers(store.getState());
    expect(portableCamo.armorKit).toBe('Sneak Suit (Camo)');
    expect(portableCamo.effectiveArmorFlags).toEqual(['sneakcamo']);
    expect(calculateUnitBV(portableCamo)).toBe(liveCamoBV);
    expect(computeInfantryStateBV(openFromContract(portableCamo)).final).toBe(
      liveCamoBV,
    );
  });

  it('persists explicit setDamageDivisor override past wrapper stripping', () => {
    const doc = loadCatalogDoc(
      'aa-mechanized-infantry-mechanized-aa-infantry.json',
    );
    const store = createInfantryStore(openFromContract(doc));

    store.getState().setDamageDivisor(3);
    expect(store.getState().bvBreakdown?.final).toBe(139);
    const portable = saveAndStripWrappers(store.getState());
    expect(portable.damageDivisor).toBe(3);
    expect(portable.customArmorDamageDivisor).toBe(3);
    expect(calculateUnitBV(portable)).toBe(139);
    expect(computeInfantryStateBV(openFromContract(portable)).final).toBe(139);
  });

  it('persists clearing augmentations and prosthetics past wrapper stripping while keeping kit and AntiMekGear', () => {
    const doc = loadCatalogDoc('manei-domini-attack-squad-tau-zombie.json');
    const store = createInfantryStore(openFromContract(doc));

    store.getState().setAugmented(false);
    const liveBV = store.getState().bvBreakdown!.final;
    const liveWeight = computeInfantryCarryingWeightFromState(store.getState());
    const portable = saveAndStripWrappers(store.getState());
    expect(portable.augmentations ?? []).toEqual([]);
    expect(portable.prostheticEnhancements).toBeUndefined();
    expect(portable.prostheticEnhancementCounts).toBeUndefined();
    expect(portable.armorKit).toBe('Word of Blake Infantry Kit');
    expect(calculateUnitBV(portable)).toBe(liveBV);
    expect(computeInfantryCarryingWeightFromContract(portable)).toEqual(
      liveWeight,
    );
    expect(computeInfantryStateBV(openFromContract(portable)).final).toBe(
      liveBV,
    );
  });

  it('persists adding and removing Beast mounts past wrapper stripping (not masked by source passthrough)', () => {
    // Adding Beast mount to a Foot stock unit
    const footDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
    const footStore = createInfantryStore(openFromContract(footDoc));
    footStore.getState().setBeastMount('Beast:Horse');
    const liveHorseWeight = computeInfantryCarryingWeightFromState(
      footStore.getState(),
    );
    const liveHorseBV = footStore.getState().bvBreakdown!.final;
    const portableHorse = saveAndStripWrappers(footStore.getState());
    expect(portableHorse.motionType).toBe('BEAST');
    expect(portableHorse.beastMount).toBe('Beast:Horse');
    expect(portableHorse.motiveType).toBe('Beast:Horse');
    expect(computeInfantryCarryingWeightFromContract(portableHorse)).toEqual(
      liveHorseWeight,
    );
    expect(calculateUnitBV(portableHorse)).toBe(liveHorseBV);

    // Removing Beast mount from an Elephant stock unit
    const elephantDoc = loadCatalogDoc(
      'beast-infantry-elephant-auto-rifle-mg.json',
    );
    const elephantStore = createInfantryStore(openFromContract(elephantDoc));
    elephantStore.getState().setBeastMount(undefined);
    const liveOnFootWeight = computeInfantryCarryingWeightFromState(
      elephantStore.getState(),
    );
    const liveOnFootBV = elephantStore.getState().bvBreakdown!.final;
    const portableOnFoot = saveAndStripWrappers(elephantStore.getState());
    expect(portableOnFoot.motionType).toBe('FOOT');
    expect(portableOnFoot.motiveType).toBe('Leg');
    expect(portableOnFoot.beastMount).toBeUndefined();
    expect(computeInfantryCarryingWeightFromContract(portableOnFoot)).toEqual(
      liveOnFootWeight,
    );
    expect(calculateUnitBV(portableOnFoot)).toBe(liveOnFootBV);
  });

  it('persists AntiMekGear removal and addition past wrapper stripping', () => {
    const jumpDoc = loadCatalogDoc('clan-jump-point-mg.json');
    const jumpStore = createInfantryStore(openFromContract(jumpDoc));
    expect(jumpStore.getState().hasAntiMechTraining).toBe(true);
    const stockWeight = computeInfantryCarryingWeightFromState(
      jumpStore.getState(),
    );
    expect(stockWeight.available && stockWeight.weightExact).toBeCloseTo(
      3.6,
      9,
    );

    jumpStore.getState().setAntiMechTraining(false);
    const editedWeight = computeInfantryCarryingWeightFromState(
      jumpStore.getState(),
    );
    expect(editedWeight.available && editedWeight.weightExact).toBeCloseTo(
      3.3,
      9,
    );
    const portableRemoved = saveAndStripWrappers(jumpStore.getState());
    expect(computeInfantryCarryingWeightFromContract(portableRemoved)).toEqual(
      editedWeight,
    );
    expect(openFromContract(portableRemoved).hasAntiMechTraining).toBe(false);

    // Adding AntiMekGear to a Foot unit without it
    const footDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
    const footStore = createInfantryStore(openFromContract(footDoc));
    expect(footStore.getState().hasAntiMechTraining).toBe(false);
    const beforeFoot = computeInfantryCarryingWeightFromState(
      footStore.getState(),
    );
    footStore.getState().setAntiMechTraining(true);
    const afterFoot = computeInfantryCarryingWeightFromState(
      footStore.getState(),
    );
    expect(
      beforeFoot.available &&
        afterFoot.available &&
        afterFoot.weightExact - beforeFoot.weightExact,
    ).toBeCloseTo(28 * 0.015, 9);
    const portableAdded = saveAndStripWrappers(footStore.getState());
    expect(computeInfantryCarryingWeightFromContract(portableAdded)).toEqual(
      afterFoot,
    );
    expect(openFromContract(portableAdded).hasAntiMechTraining).toBe(true);
  });

  it('persists secondary weapon removal and Mixed->pure techBase switch past wrapper stripping', () => {
    const aaDoc = loadCatalogDoc(
      'aa-mechanized-infantry-mechanized-aa-infantry.json',
    );
    const aaStore = createInfantryStore(openFromContract(aaDoc));
    aaStore.getState().setSecondaryWeapon(undefined, undefined);
    const liveBV = aaStore.getState().bvBreakdown!.final;
    const portableAA = saveAndStripWrappers(aaStore.getState());
    expect(portableAA.secondaryWeapon).toBeUndefined();
    expect(calculateUnitBV(portableAA)).toBe(liveBV);

    const mixedDoc = loadCatalogDoc('clan-engineer-point-demolition.json');
    const mixedStore = createInfantryStore(openFromContract(mixedDoc));
    mixedStore.getState().setTechBase(TechBase.INNER_SPHERE);
    const portablePure = saveAndStripWrappers(mixedStore.getState());
    expect(portablePure.techBase).toBe('INNER_SPHERE');
    expect(portablePure.componentTechBases).toBeUndefined();
  });

  it('preserves encumbering kit removal on artillery unit while keeping mounted artillery and ammo', () => {
    const doc = loadCatalogDoc(
      'field-artillery-platoon-fwlm-motorized-thumper-cannon-3079+.json',
    );
    const store = createInfantryStore(openFromContract(doc));
    const stockWeight = computeInfantryCarryingWeightFromState(
      store.getState(),
    );
    store.getState().setArmorKit(InfantryArmorKit.NONE);
    const liveBV = store.getState().bvBreakdown!.final;
    const portable = saveAndStripWrappers(store.getState());
    expect(portable.armorFlags ?? []).toEqual([]);
    expect(computeInfantryCarryingWeightFromContract(portable)).toEqual(
      stockWeight,
    );
    expect(calculateUnitBV(portable)).toBe(liveBV);
    expect(
      (portable.equipment ?? []).filter((m) => m.location === 'FIELD_GUNS'),
    ).toHaveLength(2);
  });

  it('persists Microcopter -> Jump motive edit and mounted artillery removal past wrapper stripping', () => {
    const microDoc = loadCatalogDoc(
      'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
    );
    const microStore = createInfantryStore(openFromContract(microDoc));
    microStore.getState().setInfantryMotive(InfantryMotive.JUMP);
    const liveJumpWeight = computeInfantryCarryingWeightFromState(
      microStore.getState(),
    );
    const liveJumpBV = microStore.getState().bvBreakdown!.final;
    const portableJump = saveAndStripWrappers(microStore.getState());
    expect(portableJump.motiveType).toBe('Jump');
    expect(portableJump.motionType).toBe('JUMP');
    expect(computeInfantryCarryingWeightFromContract(portableJump)).toEqual(
      liveJumpWeight,
    );
    expect(calculateUnitBV(portableJump)).toBe(liveJumpBV);

    // Removing non-catalog field artillery (CLArrowIV) prunes its orphaned ammo and lifts the 1-MP artillery cap
    const artilleryDoc = loadCatalogDoc('clan-field-artillery-arrow-iv.json');
    const artilleryStore = createInfantryStore(openFromContract(artilleryDoc));
    const arrowMount = artilleryStore
      .getState()
      .mountedInstallations?.find((m) => m.name === 'CLArrowIV');
    expect(arrowMount).toBeDefined();
    artilleryStore.getState().removeMountedInstallation(arrowMount!.id);
    const afterRemoveWeight = computeInfantryCarryingWeightFromState(
      artilleryStore.getState(),
    );
    const afterRemoveBV = artilleryStore.getState().bvBreakdown!.final;
    expect(
      afterRemoveWeight.available && afterRemoveWeight.weightExact,
    ).toBeCloseTo(25, 9);
    const portableNoArtillery = saveAndStripWrappers(artilleryStore.getState());
    expect(
      (portableNoArtillery.equipment ?? []).filter(
        (m) => m.location === 'FIELD_GUNS',
      ),
    ).toEqual([]);
    expect(portableNoArtillery.fieldGuns).toBeUndefined();
    expect(
      computeInfantryCarryingWeightFromContract(portableNoArtillery),
    ).toEqual(afterRemoveWeight);
    expect(calculateUnitBV(portableNoArtillery)).toBe(afterRemoveBV);
  });
});

describe('infantry duplicate mounts, exact assignment identity, and negative cases', () => {
  it('supports removeFieldGunAssignment and addFieldGun with explicit sourceRow: null', () => {
    const ac2Doc = loadCatalogDoc('field-gun-century-mhaf-wheeled-ac2.json');
    const store = createInfantryStore({
      ...openFromContract(ac2Doc),
      librarySource: undefined,
    });
    const firstId = store.getState().fieldGuns[0].assignmentId!;
    store.getState().removeFieldGunAssignment(firstId);
    expect(store.getState().fieldGuns).toHaveLength(2);

    const ac5 = findFieldGunById('ac5')!;
    store.getState().addFieldGun(buildFieldGun(ac5, 0));
    expect(store.getState().fieldGuns[2].sourceRow).toBeNull();
    const portable = saveAndStripWrappers(store.getState());
    const fieldGunNames = (portable.equipment ?? [])
      .filter((m) => m.location === 'FIELD_GUNS')
      .map((m) => m.name);
    expect(fieldGunNames.filter((n) => n === 'Autocannon/2')).toHaveLength(2);
    expect(fieldGunNames.filter((n) => n === 'Autocannon/5')).toHaveLength(1);
  });

  it('fails closed on invalid beast mounts and unresolved field equipment', () => {
    const store = createInfantryStore(createDefaultInfantryState());
    expect(() => store.getState().setBeastMount('Beast:NotARealBeast')).toThrow(
      /Invalid infantry beast mount/i,
    );

    const unresolvedDoc = UnitContract.parse({
      ...loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json'),
      equipment: [
        {
          id: 'nonexistent-field-gun-xyz',
          name: 'Nonexistent Field Gun XYZ',
          location: 'FIELD_GUNS',
        },
      ],
    });
    const portableUnresolved = saveAndStripWrappers({
      ...openFromContract(unresolvedDoc),
      librarySource: undefined,
    });
    const weight =
      computeInfantryCarryingWeightFromContract(portableUnresolved);
    expect(weight.available).toBe(false);
  });
});
