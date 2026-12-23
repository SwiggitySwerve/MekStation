import fs from 'fs';
import path from 'path';

import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { infantryEditedEquipment } from '@/utils/construction/infantry/infantrySourceMounts';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

const INFANTRY_DIR = 'public/data/units/infantry';

/**
 * 45 representative infantry catalog units spanning every feature class:
 * 30 evenly sampled corpus units + 15 targeted feature units (artillery,
 * Clan/IS/Mixed field guns, AntiMekGear, specializations, Microcopter,
 * Motorized SCUBA, Beast mounts, Manei Domini cybernetics/prosthetics,
 * Sneak Suits, faction armor kits, duplicate trooper/gun rows).
 */
const REPRESENTATIVE_UNIT_FILES = [
  'aa-jump-infantry-292nd-league-regulars.json',
  'beast-infantry-kangaroo-sniper.json',
  'clan-field-gun-point-tracked-clbx10-advanced.json',
  'clan-field-gunners-uac5.json',
  'clan-jump-point-mauser-iic-advanced.json',
  'clan-mechanized-tracked-point-srm.json',
  'clan-support-point-25-person.json',
  'field-artillery-platoon-affs-tracked-thumper-3067+.json',
  'field-artillery-platoon-fwlm-motorized-thumper-cannon-3079+.json',
  'field-gun-century-mhaf-wheeled-ac2.json',
  'field-gun-level-i-wobm-tracked-rac2.json',
  'field-gun-platoon-affs-wheeled-ac20-3067+.json',
  'field-gun-platoon-ccaf-wheeled-ac10-3045+.json',
  'field-gun-platoon-dcms-wheeled-lbx10-3040+.json',
  'field-gun-platoon-lcaf-tracked-uac20-3060+.json',
  'field-gunners-lbx2.json',
  'foot-platoon-affs-riot-police-3067+.json',
  'foot-platoon-dcms-rifle-2620+.json',
  'foot-squad-anti-mech-flamer.json',
  'jump-laser-infantry-principes-iii-103rd-jump-battalion.json',
  'jump-platoon-comstar-rifle.json',
  'manei-domini-recon-squad-tau-wraith.json',
  'mechanized-hover-platoon-ccaf-srm-3055+.json',
  'mechanized-tracked-level-i-comguards-lrm.json',
  'mechanized-tracked-platoon-dcms-combat-engineers-2620+.json',
  'mechanized-wheeled-century-mhaf-mg.json',
  'mechanized-wheeled-platoon-ccaf-rifle-aa-3056+.json',
  'mob-huge.json',
  'motorized-platoon-ccaf-laser-tag-3051+.json',
  'motorized-platoon-lcaf-mg-3058+.json',
  'clan-field-gun-point-motorized-ac2-basic.json',
  'beast-infantry-branth-sniper.json',
  'frogmen-blue-water-marine-response-teams-frogmen.json',
  'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
  'beast-infantry-aerial.json',
  'manei-domini-attack-squad-tau-zombie.json',
  'commando-battlefield-infiltration-units.json',
  'clan-foot-point-laser-marine.json',
  'foot-platoon-rifle-mountain.json',
  'foot-platoon-laser-tag.json',
  'foot-platoon-laser-heavy-xct.json',
  'foot-platoon-rifle-paratrooper.json',
  'clan-jump-point-mg.json',
  'clan-engineer-point-demolition.json',
  'clan-field-artillery-arrow-iv.json',
] as const;

function loadCatalogDoc(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
}

function openFromContract(doc: IUnitContract): InfantryState {
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

function saveAndStripWrappers(state: InfantryState): IUnitContract {
  const saved = JSON.parse(
    JSON.stringify(
      serializeCustomSmallUnitState(state, {
        id: `custom-${state.id}`,
        chassis: state.chassis,
        variant: state.model,
        era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
      }),
    ),
  ) as Record<string, unknown>;
  delete saved.smallUnitEditor;
  delete saved.sourceDefinition;
  delete saved.librarySource;
  return UnitContract.parse(saved);
}

describe('infantry portable round-trip without librarySource (45 representative units)', () => {
  it.each(REPRESENTATIVE_UNIT_FILES)(
    'preserves exact carrying mass, terms, BV, installations, and tech side without librarySource: %s',
    (filename) => {
      const doc = loadCatalogDoc(filename);
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);
      expect(stockWeight.available).toBe(true);
      const stockBV = calculateUnitBV(doc);

      const mapped = openFromContract(doc);
      const withoutSource: InfantryState = {
        ...mapped,
        librarySource: undefined,
      };

      // Live state without librarySource must preserve exact mass and BV.
      expect(computeInfantryCarryingWeightFromState(withoutSource)).toEqual(
        stockWeight,
      );
      expect(computeInfantryStateBV(withoutSource).final).toBe(stockBV);

      // Save without librarySource, strip editor wrappers, and reopen cold.
      const portable = saveAndStripWrappers(withoutSource);
      expect(computeInfantryCarryingWeightFromContract(portable)).toEqual(
        stockWeight,
      );
      expect(calculateUnitBV(portable)).toBe(stockBV);
      expect(portable.techBase).toBe(doc.techBase);
      // ConvInfantry.java:1230-1266 (48fcb2f64) distinguishes the native
      // properties of a suit from the smaller set of BV modifiers.
      expect(portable.effectiveArmorFlags ?? []).toEqual(
        doc.effectiveArmorFlags ?? [],
      );
      expect(portable.armorFlags ?? []).toEqual(doc.armorFlags ?? []);
      expect(portable.componentTechBases?.chassis).toBe(
        doc.componentTechBases?.chassis,
      );

      const reopened = openFromContract(portable);
      expect(computeInfantryCarryingWeightFromState(reopened)).toEqual(
        stockWeight,
      );
      expect(computeInfantryStateBV(reopened).final).toBe(stockBV);
    },
  );
});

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
  it('preserves Paramedics (bit 256), Submarine, and Microlite declarations without librarySource', () => {
    const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');

    // Paramedics (256) adds +0.05 t/trooper (TestInfantry.java:643-646) despite mapping to InfantrySpecialization.NONE
    const paramedicsDoc = UnitContract.parse({
      ...baseFoot,
      specializations: 256,
    });
    const paramedicsWeight =
      computeInfantryCarryingWeightFromContract(paramedicsDoc);
    const paramedicsPortable = saveAndStripWrappers({
      ...openFromContract(paramedicsDoc),
      librarySource: undefined,
    });
    expect(paramedicsPortable.specializations).toBe(256);
    expect(
      computeInfantryCarryingWeightFromContract(paramedicsPortable),
    ).toEqual(paramedicsWeight);

    // Submarine (0.9 t/trooper, walk 0 / umu 3, SCUBA bit 4096)
    const submarineDoc = UnitContract.parse({
      ...baseFoot,
      motionType: 'SUBMARINE',
      motiveType: 'Submarine',
      specializations: 4096,
    });
    const subWeight = computeInfantryCarryingWeightFromContract(submarineDoc);
    const subBV = calculateUnitBV(submarineDoc);
    const subPortable = saveAndStripWrappers({
      ...openFromContract(submarineDoc),
      librarySource: undefined,
    });
    expect(subPortable.motionType).toBe('SUBMARINE');
    expect(subPortable.motiveType).toBe('Submarine');
    expect(subPortable.specializations).toBe(4096);
    expect(computeInfantryCarryingWeightFromContract(subPortable)).toEqual(
      subWeight,
    );
    expect(calculateUnitBV(subPortable)).toBe(subBV);

    // Microlite (1.4 t/trooper vs 1.9 VTOL, jump 6 vs 5)
    const microliteDoc = UnitContract.parse({
      ...baseFoot,
      motionType: 'VTOL',
      motiveType: 'Microlite',
      platoon: { squadSize: 5, squadCount: 2, totalTroopers: 10 },
    });
    const microliteWeight =
      computeInfantryCarryingWeightFromContract(microliteDoc);
    const microliteBV = calculateUnitBV(microliteDoc);
    const microlitePortable = saveAndStripWrappers({
      ...openFromContract(microliteDoc),
      librarySource: undefined,
    });
    expect(microlitePortable.motionType).toBe('VTOL');
    expect(microlitePortable.motiveType).toBe('Microlite');
    expect(
      computeInfantryCarryingWeightFromContract(microlitePortable),
    ).toEqual(microliteWeight);
    expect(calculateUnitBV(microlitePortable)).toBe(microliteBV);
  });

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
  it('preserves duplicate trooper gear, duplicate Clan field guns, and exact single-assignment removal', () => {
    // Duplicate trooper Demolition Charges
    const demoDoc = loadCatalogDoc('clan-engineer-point-demolition.json');
    const demoPortable = saveAndStripWrappers({
      ...openFromContract(demoDoc),
      librarySource: undefined,
    });
    expect(
      (demoPortable.equipment ?? []).filter(
        (m) => m.name === 'Demolition Charge' && m.location === 'TROOPERS',
      ),
    ).toHaveLength(2);

    // Duplicate catalog field guns (3x AC/2 + 3x ammo): remove exactly ONE assignment
    const ac2Doc = loadCatalogDoc('field-gun-century-mhaf-wheeled-ac2.json');
    const ac2State = openFromContract(ac2Doc);
    expect(ac2State.fieldGuns).toHaveLength(3);
    const oneRemoved: InfantryState = {
      ...ac2State,
      librarySource: undefined,
      fieldGuns: ac2State.fieldGuns.slice(1),
    };
    const portableTwo = saveAndStripWrappers(oneRemoved);
    const remainingGuns = (portableTwo.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS' && m.name === 'Autocannon/2',
    );
    const remainingAmmo = (portableTwo.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS' && m.name === 'IS Ammo AC/2',
    );
    expect(remainingGuns).toHaveLength(2);
    expect(remainingAmmo).toHaveLength(3);

    // Removing ALL 3 AC/2 guns prunes orphaned IS Ammo AC/2 bins
    const allRemoved: InfantryState = {
      ...ac2State,
      librarySource: undefined,
      fieldGuns: [],
    };
    const portableZero = saveAndStripWrappers(allRemoved);
    expect(
      (portableZero.equipment ?? []).filter((m) => m.location === 'FIELD_GUNS'),
    ).toEqual([]);
    expect(portableZero.fieldGuns).toBeUndefined();
  });

  it('keeps the exact surviving spelling when removing one of two duplicate-type assignments by identity', () => {
    const ac5 = findFieldGunById('ac5')!;
    const kept = infantryEditedEquipment(
      {
        mountedInstallations: [
          {
            id: 'inf-mount-0',
            equipmentId: 'autocannon-5',
            name: 'Autocannon/5',
            location: 'FIELD_GUNS',
            sourceRow: 0,
          },
          {
            id: 'inf-mount-1',
            equipmentId: 'isac5',
            name: 'ISAC5',
            location: 'FIELD_GUNS',
            sourceRow: 1,
          },
        ],
      },
      [
        {
          ...buildFieldGun(ac5, 0),
          assignmentId: 'inf-mount-1',
          sourceRow: 1,
        },
      ],
    );
    expect(kept).toEqual([
      { id: 'isac5', name: 'ISAC5', location: 'FIELD_GUNS' },
    ]);
  });

  it('rejects duplicate or missing assignment identities instead of silently aliasing', () => {
    const ac5 = findFieldGunById('ac5')!;
    const base = {
      mountedInstallations: [
        {
          id: 'inf-mount-0',
          equipmentId: 'autocannon-5',
          name: 'Autocannon/5',
          location: 'FIELD_GUNS' as const,
          sourceRow: 0,
        },
      ],
    };

    // Two field guns claiming the exact same assignment row
    expect(() =>
      infantryEditedEquipment(base, [
        { ...buildFieldGun(ac5, 0), assignmentId: 'inf-mount-0', sourceRow: 0 },
        { ...buildFieldGun(ac5, 0), assignmentId: 'inf-mount-0', sourceRow: 0 },
      ]),
    ).toThrow(/duplicate|already claimed/i);

    // Field gun claiming a missing source row
    expect(() =>
      infantryEditedEquipment(base, [
        { ...buildFieldGun(ac5, 0), assignmentId: 'inf-mount-9', sourceRow: 9 },
      ]),
    ).toThrow(/missing|unknown/i);

    // Mismatched assignmentId vs sourceRow on two distinct rows
    expect(() =>
      infantryEditedEquipment(
        {
          mountedInstallations: [
            {
              id: 'inf-mount-0',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 0,
            },
            {
              id: 'inf-mount-1',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 1,
            },
          ],
        },
        [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-0',
            sourceRow: 1,
          },
        ],
      ),
    ).toThrow(/mismatched/i);

    // Duplicate sourceRow inside mountedInstallations itself
    expect(() =>
      infantryEditedEquipment(
        {
          mountedInstallations: [
            {
              id: 'inf-mount-0',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 0,
            },
            {
              id: 'inf-mount-1',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 0,
            },
          ],
        },
        [],
      ),
    ).toThrow(/duplicate infantry source equipment row/i);
  });

  it('preserves disposableWeapon and srmMunition when present and omits invented defaults on fresh drafts', () => {
    const fresh = createDefaultInfantryState();
    const portableFresh = saveAndStripWrappers(fresh);
    expect(portableFresh.equipment).toBeUndefined();
    expect(portableFresh.fieldGuns).toBeUndefined();
    expect(portableFresh.specializations).toBeUndefined();
    expect(portableFresh.componentTechBases).toBeUndefined();
    expect(portableFresh.disposableWeapon).toBeUndefined();
    expect(portableFresh.srmMunition).toBeUndefined();

    // Synthetic unit with disposableWeapon + srmMunition
    const baseDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
    const withExtras = UnitContract.parse({
      ...baseDoc,
      rulesLevel: 'ADVANCED',
      disposableWeapon: 'InfantryDisposableSRM',
      srmMunition: 'Inferno',
    });
    const portableExtras = saveAndStripWrappers({
      ...openFromContract(withExtras),
      librarySource: undefined,
    });
    expect(portableExtras.disposableWeapon).toBe('InfantryDisposableSRM');
    expect(portableExtras.srmMunition).toBe('Inferno');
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
