/**
 * Targeted Battle Armor Portable Contract Round-Trip, Edit-Fidelity, and
 * Negative-Rejection Tests.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins):
 * - `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BattleArmor.java:112-120,1820-1828` (manipulator internal names & arm lookup)
 *   - `BLKBattleArmorFile.java:69-79,146-156,213-255` (exoskeleton, HarJel, turret, mount qualifiers)
 *   - `BLKFile.java:1499-1535,1950-1989` (equipment line encoding & armor tech level)
 *   - `ArmorType.java:1422-1834` (IS/Clan per-point armor weight & TechBase.ALL normalization)
 *   - `TestBattleArmor.java:435-525,1170-1314` (per-trooper mass & squad totals)
 */

import fs from 'node:fs';
import path from 'node:path';

import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { deriveBattleArmorSourceMass } from '@/utils/construction/battlearmor/sourceMassAdapter';
import { projectBattleArmorStateToBlkSource } from '@/utils/construction/battlearmor/suitMassProjection';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { projectBattleArmorDefinition } from '../battleArmorDefinitionProjection';
import { UnsupportedUnitConfigurationError } from '../movementConfiguration';
import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

const BA_DIR = 'public/data/units/battlearmor';

/**
 * 36 representative Battle Armor units covering null/magnetic/vibro/cargo-lifter
 * manipulators, opposite-side armor tech, explicit -1 armor tech, DWP, SSWM,
 * APM, ammo :Shots#, variable :SIZE:, heterogeneous Trooper N mounts, slotless
 * gear, duplicate mounts, Quad modular turrets, exoskeletons, VTOL/UMU/Leg/Jump
 * motion modes, and all BA armor types.
 */
const REPRESENTATIVE_BA_FILES = [
  'Ailette Rescue PA(L) (Sqd4).json',
  'Black Wolf Battle Armor [Plasma](Sqd4).json',
  'Cavalier II Battle Armor [Flamer](Sqd4).json',
  'Cavalier II Battle Armor [MRR](Sqd4).json',
  'Elemental Battle Armor (Fire) [Flamer](Sqd6).json',
  'Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
  'Elemental Battle Armor [Laser](Sqd5).json',
  'Achileus Light Battle Armor (WoB)(Sqd4).json',
  'Achileus Light Battle Armor [David](Sqd4).json',
  'Gray Death Strike Suit (HarJel)(Sqd4).json',
  'Centaur Battle Armor (Sqd4).json',
  'Cuchulainn Support Armor (Sqd4).json',
  'Callisto Battle Armor A [Bearhunter](Sqd4).json',
  'Buraq Fast Battle Armor (Support)(Sqd4).json',
  'Clan Interface Armor (Sqd1).json',
  'Groundhog Exoskeleton CEX-205 [Cargo Lifter](Sqd4).json',
  'Groundhog Exoskeleton CEX-205 [Basic Manipulator](Sqd5).json',
  "Groundhog Exoskeleton 'Master Thief'(Sqd1).json",
  'HeavyHauler Exoskeleton (Sqd4).json',
  'Ailette Zero-G Engineering Exoskeleton (Sqd4).json',
  'Gladiator Exoskeleton [AG](Sqd4).json',
  'Fenrir Battle Armor [ERML](Sqd4).json',
  'Fenrir Battle Armor [SL](Sqd5).json',
  'Salamander Battle Armor (Anti-Infantry)(Sqd4).json',
  'Fa Shih Battle Armor 2 [MG](Sqd4).json',
  'Fa Shih Battle Armor [Flamer](Sqd4).json',
  'Kobold Battle Armor IIC (Sqd4).json',
  'Sylph Battle Armor (Sqd4).json',
  'Sea Fox Amphibious Armor (Sqd4).json',
  'Undine Battle Armor (Sqd4).json',
  'Kage Light Battle Armor [MG](Sqd6).json',
  'Tengu Heavy Battle Armor [ML](Sqd6).json',
  "Djinn Battle Armor (Reflective) 'Terrorizer' [MG] (Sqd6).json",
  'IS Standard Battle Armor [Magnetic](Sqd4).json',
  'Salrilla Exoskeleton [Mine Clearance](Sqd6).json',
  'Golem Assault Armor (Rock Golem)(Sqd4).json',
] as const;

function readCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}

function saveIdentity(
  state: ReturnType<typeof mapBattleArmorDefinitionToState>,
  id = 'custom-ba-portable',
) {
  return {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state),
  };
}

function stripEditorWrappers(saved: IUnitContract): IUnitContract {
  const clone = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  for (const wrapper of [
    'smallUnitEditor',
    'sourceDefinition',
    'librarySource',
  ]) {
    delete clone[wrapper];
  }
  return UnitContract.parse(clone);
}

function measureState(
  state: ReturnType<typeof mapBattleArmorDefinitionToState>,
) {
  const projected = projectBattleArmorStateToBlkSource(state);
  if (!projected.ok) {
    return { ok: false as const, reason: projected.reason };
  }
  const facts = deriveBattleArmorSourceMass(projected.source);
  if (!Number.isFinite(facts.weightTotal)) {
    return {
      ok: false as const,
      reason: facts.unavailable ?? JSON.stringify(facts.termGaps),
    };
  }
  return {
    ok: true as const,
    quantities: facts.quantities,
    terms: facts.terms,
    maxKg: Math.max(...facts.troopers.map((t) => Math.round(t.total * 1000))),
    storedKg: state.weightPerTrooper,
    armorTech: projected.source.armorTech,
    rawTags: projected.source.rawTags,
  };
}

function mountSummary(
  state: ReturnType<typeof mapBattleArmorDefinitionToState>,
) {
  return state.equipment.map((m) => ({
    equipmentId: m.equipmentId,
    name: m.name,
    location: m.location,
    unitLocation: m.unitLocation,
    isAPMount: m.isAPMount,
    isTurretMounted: m.isTurretMounted,
  }));
}

describe('Battle Armor non-circular portable contract round-trip (36 representative units)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it.each(REPRESENTATIVE_BA_FILES)(
    'round-trips %s with librarySource removed before serialize and editor wrappers stripped',
    (filename) => {
      const doc = readCatalogBA(filename);
      const original = mapBattleArmorDefinitionToState(doc);
      const beforeMass = measureState(original);
      expect(beforeMass.ok).toBe(true);
      const beforeBV = calculateUnitBV(doc);

      // Remove librarySource BEFORE serialize so no source passthrough can mask losses.
      const withoutSource = { ...original, librarySource: undefined };
      const saved = serializeCustomSmallUnitState(
        withoutSource,
        saveIdentity(withoutSource, `custom-${doc.id}`),
      );
      const portable = stripEditorWrappers(saved);

      expect(portable.manipulators).toEqual(doc.manipulators);
      expect(portable.armor?.sourceTechLevel).toBe(doc.armor?.sourceTechLevel);
      expect(portable.isExoskeleton).toBe(doc.isExoskeleton);
      expect(portable.clanExoWithoutHarJel).toBe(doc.clanExoWithoutHarJel);
      expect(portable.turretSize).toBe(doc.turretSize);
      expect(portable.hasModularTurret).toBe(doc.hasModularTurret);

      const reopened = mapBattleArmorDefinitionToState(portable);
      const afterMass = measureState(reopened);
      expect(afterMass).toEqual(beforeMass);
      expect(mountSummary(reopened)).toEqual(mountSummary(original));
      expect(reopened.leftManipulator).toBe(original.leftManipulator);
      expect(reopened.rightManipulator).toBe(original.rightManipulator);
      expect(reopened.sourceArmorTech).toBe(original.sourceArmorTech);
      expect(reopened.isExoskeleton).toBe(original.isExoskeleton);
      expect(reopened.clanExoWithoutHarJel).toBe(original.clanExoWithoutHarJel);

      expect(calculateUnitBV(portable)).toBe(beforeBV);
      expect(
        createBattleArmorStore(reopened).getState().bvBreakdown?.final,
      ).toBe(beforeBV);
    },
  );
});

describe('Battle Armor stock save, edit fidelity, absence preservation, and negative rejection', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('preserves unchanged stock save verbatim with librarySource intact and matches portable reopen', () => {
    for (const filename of [
      'Ailette Rescue PA(L) (Sqd4).json',
      'Centaur Battle Armor (Sqd4).json',
      'Fenrir Battle Armor [ERML](Sqd4).json',
      'Salamander Battle Armor (Anti-Infantry)(Sqd4).json',
    ]) {
      const doc = readCatalogBA(filename);
      const original = mapBattleArmorDefinitionToState(doc);
      const saved = serializeCustomSmallUnitState(
        original,
        saveIdentity(original, `custom-${doc.id}`),
      );
      expect(saved.equipment).toEqual(doc.equipment);
      expect(saved.manipulators).toEqual(doc.manipulators);
      expect(saved.armor).toEqual(doc.armor);

      const portable = stripEditorWrappers(saved);
      const reopened = mapBattleArmorDefinitionToState(portable);
      expect(measureState(reopened)).toEqual(measureState(original));
      expect(calculateUnitBV(portable)).toBe(calculateUnitBV(doc));
    }
  });

  it('saves manipulator removal and replacement cleanly without emitting legacy "None" or throwing on portable reopen', () => {
    const doc = readCatalogBA(
      'Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
    );
    const store = createBattleArmorStore(mapBattleArmorDefinitionToState(doc));

    // Remove Battle Claw -> leftArm must serialize as null, never "None"
    store.getState().setLeftManipulator(ManipulatorType.NONE);
    const liveNoneMass = measureState(store.getState());
    const liveNoneBV = store.getState().bvBreakdown!.final;

    const savedNone = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    expect(savedNone.manipulators).toEqual({ leftArm: null, rightArm: null });
    const portableNone = stripEditorWrappers(savedNone);
    const reopenedNone = mapBattleArmorDefinitionToState(portableNone);
    expect(reopenedNone.leftManipulator).toBe(ManipulatorType.NONE);
    expect(reopenedNone.rightManipulator).toBe(ManipulatorType.NONE);
    expect(measureState(reopenedNone)).toEqual(liveNoneMass);
    expect(calculateUnitBV(portableNone)).toBe(liveNoneBV);

    // Reopen and add a Battle Vibro claw on right arm -> survives second portable save/reopen
    const store2 = createBattleArmorStore(reopenedNone);
    store2.getState().setRightManipulator(ManipulatorType.BATTLE_VIBRO);
    const liveVibroMass = measureState(store2.getState());
    const liveVibroBV = store2.getState().bvBreakdown!.final;

    const savedVibro = serializeCustomSmallUnitState(
      store2.getState(),
      saveIdentity(store2.getState()),
    );
    expect(savedVibro.manipulators).toEqual({
      leftArm: null,
      rightArm: 'BABattleClawVibro',
    });
    const portableVibro = stripEditorWrappers(savedVibro);
    const reopenedVibro = mapBattleArmorDefinitionToState(portableVibro);
    expect(reopenedVibro.rightManipulator).toBe(ManipulatorType.BATTLE_VIBRO);
    expect(measureState(reopenedVibro)).toEqual(liveVibroMass);
    expect(calculateUnitBV(portableVibro)).toBe(liveVibroBV);
  });

  it('clears stale opposite-side sourceArmorTech on armor type edit (not masked by source merge) while keeping it on unrelated edits', () => {
    // Ailette Rescue PA(L): IS chassis with sourceTechLevel=2 (Clan Standard 25 kg/pt)
    const doc = readCatalogBA('Ailette Rescue PA(L) (Sqd4).json');

    // Unrelated edit (armor points 1 -> 2): sourceArmorTech=2 MUST remain preserved (2 * 25 kg = 50 kg)
    const storeUnrelated = createBattleArmorStore(
      mapBattleArmorDefinitionToState(doc),
    );
    storeUnrelated.getState().setArmorPerTrooper(2);
    expect(storeUnrelated.getState().sourceArmorTech).toBe(2);
    expect(storeUnrelated.getState().weightPerTrooper).toBe(400); // 375 + 25 kg
    const unrelatedPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        storeUnrelated.getState(),
        saveIdentity(storeUnrelated.getState()),
      ),
    );
    expect(unrelatedPortable.armor?.sourceTechLevel).toBe(2);
    const reopenedUnrelated =
      mapBattleArmorDefinitionToState(unrelatedPortable);
    expect(reopenedUnrelated.weightPerTrooper).toBe(400);
    expect(measureState(reopenedUnrelated)).toEqual(
      measureState(storeUnrelated.getState()),
    );

    // Armor type edit (Standard -> Reactive): stale Clan sourceTechLevel=2 MUST be cleared
    // so live store AND portable reopen both weigh IS Reactive (60 kg/pt, +35 kg -> 410 kg)
    const storeArmorEdit = createBattleArmorStore(
      mapBattleArmorDefinitionToState(doc),
    );
    storeArmorEdit.getState().setBaArmorType(BAArmorType.REACTIVE);
    expect(storeArmorEdit.getState().sourceArmorTech).toBeUndefined();
    expect(storeArmorEdit.getState().weightPerTrooper).toBe(410);
    const armorEditSaved = serializeCustomSmallUnitState(
      storeArmorEdit.getState(),
      saveIdentity(storeArmorEdit.getState()),
    );
    const armorEditPortable = stripEditorWrappers(armorEditSaved);
    expect(armorEditPortable.armor?.type).toBe('REACTIVE');
    expect(armorEditPortable.armor?.sourceTechLevel).toBeUndefined();
    const reopenedArmorEdit =
      mapBattleArmorDefinitionToState(armorEditPortable);
    expect(reopenedArmorEdit.sourceArmorTech).toBeUndefined();
    expect(reopenedArmorEdit.weightPerTrooper).toBe(410);
    expect(measureState(reopenedArmorEdit)).toEqual(
      measureState(storeArmorEdit.getState()),
    );
    expect(calculateUnitBV(armorEditPortable)).toBe(
      storeArmorEdit.getState().bvBreakdown!.final,
    );
  });

  it('applies setTechBase on a Mixed-tech Clan-chassis BA without being masked by techBaseMode/chassisTechBase', () => {
    const doc = readCatalogBA('Black Wolf Battle Armor [Plasma](Sqd4).json');
    const store = createBattleArmorStore(mapBattleArmorDefinitionToState(doc));
    expect(store.getState().techBaseMode).toBe(TechBaseMode.MIXED);
    expect(store.getState().chassisTechBase).toBe(TechBase.CLAN);

    // Switch to pure Inner Sphere: live mass & portable save must both reflect IS chassis + IS Reactive armor
    store.getState().setTechBase(TechBase.INNER_SPHERE);
    expect(store.getState().techBase).toBe(TechBase.INNER_SPHERE);
    expect(store.getState().techBaseMode).toBeUndefined();
    expect(store.getState().chassisTechBase).toBeUndefined();
    expect(store.getState().sourceArmorTech).toBeUndefined();
    const liveMass = measureState(store.getState());
    const liveBV = store.getState().bvBreakdown!.final;

    const saved = serializeCustomSmallUnitState(
      store.getState(),
      saveIdentity(store.getState()),
    );
    const portable = stripEditorWrappers(saved);
    expect(portable.techBase).toBe('INNER_SPHERE');
    expect(portable.armor?.sourceTechLevel).toBeUndefined();
    const reopened = mapBattleArmorDefinitionToState(portable);
    expect(reopened.techBase).toBe(TechBase.INNER_SPHERE);
    expect(reopened.techBaseMode).toBeUndefined();
    expect(measureState(reopened)).toEqual(liveMass);
    expect(calculateUnitBV(portable)).toBe(liveBV);
  });

  it('preserves duplicate mount removal, moves, AP-mount toggles, and Quad turret edits across portable reopen', () => {
    // 1. Duplicate DWP ammo bin removal on Centaur (two identical ISBATubeArtilleryAmmo rows)
    const centaur = readCatalogBA('Centaur Battle Armor (Sqd4).json');
    const centaurStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(centaur),
    );
    const ammoMounts = centaurStore
      .getState()
      .equipment.filter((m) => m.name === 'ISBATubeArtilleryAmmo');
    expect(ammoMounts).toHaveLength(2);
    centaurStore.getState().removeEquipment(ammoMounts[0].id);
    const centaurLiveMass = measureState(centaurStore.getState());
    const centaurPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        { ...centaurStore.getState(), librarySource: undefined },
        saveIdentity(centaurStore.getState()),
      ),
    );
    const centaurReopened = mapBattleArmorDefinitionToState(centaurPortable);
    expect(
      centaurReopened.equipment.filter(
        (m) => m.name === 'ISBATubeArtilleryAmmo',
      ),
    ).toHaveLength(1);
    expect(
      centaurReopened.equipment.find((m) => m.name === 'ISBATubeArtilleryAmmo')
        ?.equipmentId,
    ).toBe('ISBATubeArtilleryAmmo:DWP:Shots4#');
    expect(measureState(centaurReopened)).toEqual(centaurLiveMass);

    // 2. Quad turret resize & removal on Fenrir
    const fenrir = readCatalogBA('Fenrir Battle Armor [ERML](Sqd4).json');
    const fenrirStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(fenrir),
    );
    fenrirStore.getState().setTurretSize(2);
    fenrirStore.getState().setModularTurret(false);
    const resizedMass = measureState(fenrirStore.getState());
    const resizedPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        fenrirStore.getState(),
        saveIdentity(fenrirStore.getState()),
      ),
    );
    expect(resizedPortable.turretSize).toBe(2);
    expect(resizedPortable.hasModularTurret).toBe(false);
    const resizedReopened = mapBattleArmorDefinitionToState(resizedPortable);
    expect(measureState(resizedReopened)).toEqual(resizedMass);

    // Reopen, relocate turret weapon to BODY, and remove turret completely
    const fenrirStore2 = createBattleArmorStore(resizedReopened);
    const turretWeapon = fenrirStore2
      .getState()
      .equipment.find((m) => m.location === BattleArmorLocation.TURRET);
    if (!turretWeapon) throw new Error('Expected Fenrir turret weapon');
    fenrirStore2
      .getState()
      .updateEquipmentLocation(turretWeapon.id, BattleArmorLocation.BODY);
    fenrirStore2.getState().setTurretMount(false);
    const removedMass = measureState(fenrirStore2.getState());
    const removedPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        fenrirStore2.getState(),
        saveIdentity(fenrirStore2.getState()),
      ),
    );
    expect(removedPortable.turretSize).toBeUndefined();
    expect(removedPortable.hasModularTurret).toBeUndefined();
    const removedReopened = mapBattleArmorDefinitionToState(removedPortable);
    expect(measureState(removedReopened)).toEqual(removedMass);

    // Fail-closed: a Quad portable doc with a TURRET-mounted weapon and absent turretSize must refuse mass
    const orphanTurretStore = createBattleArmorStore(resizedReopened);
    orphanTurretStore.getState().setTurretMount(false);
    const orphanPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        orphanTurretStore.getState(),
        saveIdentity(orphanTurretStore.getState()),
      ),
    );
    const orphanReopened = mapBattleArmorDefinitionToState(orphanPortable);
    expect(Number.isNaN(orphanReopened.weightPerTrooper)).toBe(true);
    expect(measureState(orphanReopened).ok).toBe(false);

    // 3. VTOL movement edit on Kobold IIC (vtolMP tracks jumpMP and clears on mode switch)
    const kobold = readCatalogBA('Kobold Battle Armor IIC (Sqd4).json');
    const koboldStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(kobold),
    );
    koboldStore.getState().setJumpMP(4);
    const vtolPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        koboldStore.getState(),
        saveIdentity(koboldStore.getState()),
      ),
    );
    expect(vtolPortable.movement).toEqual({
      groundMP: 1,
      jumpMP: 4,
      umuMP: 0,
      vtolMP: 4,
    });
    koboldStore.getState().setMotionType(SquadMotionType.JUMP);
    const jumpPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        koboldStore.getState(),
        saveIdentity(koboldStore.getState()),
      ),
    );
    expect(jumpPortable.movement?.vtolMP).toBeUndefined();
  });

  it('preserves explicit absence on new drafts and sourceTechLevel-absent definitions without inventing facts', () => {
    const fresh = createDefaultBattleArmorState();
    expect(fresh.sourceArmorTech).toBeUndefined();
    expect(fresh.isExoskeleton).toBeUndefined();
    expect(fresh.clanExoWithoutHarJel).toBeUndefined();

    const portable = stripEditorWrappers(
      serializeCustomSmallUnitState(fresh, {
        id: 'custom-fresh-ba',
        chassis: fresh.chassis,
        variant: fresh.model,
        era: Era.CLAN_INVASION,
      }),
    );
    expect(portable.armor?.sourceTechLevel).toBeUndefined();
    expect(portable.isExoskeleton).toBeUndefined();
    expect(portable.clanExoWithoutHarJel).toBeUndefined();
    expect(portable.turretSize).toBeUndefined();
    expect(portable.manipulators).toEqual({
      leftArm: 'BABattleClaw',
      rightArm: 'BABattleClaw',
    });

    const reopened = mapBattleArmorDefinitionToState(portable);
    expect(reopened.sourceArmorTech).toBeUndefined();
    expect(reopened.isExoskeleton).toBeUndefined();
    expect(reopened.clanExoWithoutHarJel).toBeUndefined();
    expect(measureState(reopened)).toEqual(measureState(fresh));

    // Stock BA with armor.sourceTechLevel explicitly omitted must keep it absent
    const doc = readCatalogBA('Elemental Battle Armor [Laser](Sqd5).json');
    const withoutArmorTech = UnitContract.parse({
      ...doc,
      armor: { type: doc.armor!.type, perTrooper: doc.armor!.perTrooper },
    });
    const mapped = mapBattleArmorDefinitionToState(withoutArmorTech);
    expect(mapped.sourceArmorTech).toBeUndefined();
    const savedPortable = stripEditorWrappers(
      serializeCustomSmallUnitState(
        { ...mapped, librarySource: undefined },
        saveIdentity(mapped),
      ),
    );
    expect(savedPortable.armor?.sourceTechLevel).toBeUndefined();
  });

  it('rejects negative/invalid qualifiers, unknown manipulators, legacy "None", invalid exoskeleton flags, and duplicate sourceRows', () => {
    const base = createDefaultBattleArmorState();

    // Legacy "None" manipulator string still refused on reopen
    const doc = readCatalogBA('Elemental Battle Armor [Laser](Sqd5).json');
    expect(() =>
      mapBattleArmorDefinitionToState(
        UnitContract.parse({
          ...doc,
          manipulators: { leftArm: 'None', rightArm: null },
        }),
      ),
    ).toThrow(UnsupportedUnitConfigurationError);

    // Unknown manipulator on projection
    expect(() =>
      projectBattleArmorDefinition({
        ...base,
        leftManipulator: 'InvalidClaw' as ManipulatorType,
      }),
    ).toThrow(TypeError);

    // Negative / malformed equipment qualifiers
    for (const badId of [
      'BA-SRM2 Ammo:Shots-1#',
      'BA-SRM2 Ammo:Shotsabc#',
      'BACargoLifter:SIZE:-1',
      'BACargoLifter:SIZE:bad',
    ]) {
      expect(() =>
        projectBattleArmorDefinition({
          ...base,
          equipment: [
            {
              id: 'm1',
              equipmentId: badId,
              name: badId.split(':')[0],
              location: BattleArmorLocation.BODY,
              isAPMount: false,
              isTurretMounted: false,
              isModular: false,
            },
          ],
        }),
      ).toThrow(TypeError);
    }

    // Negative armor tech, turret size, armor, squadSize
    expect(() =>
      projectBattleArmorDefinition({ ...base, sourceArmorTech: -2 }),
    ).toThrow(TypeError);
    expect(() =>
      projectBattleArmorDefinition({
        ...base,
        chassisType: BattleArmorChassisType.QUAD,
        turretSize: -1,
      }),
    ).toThrow(TypeError);
    expect(() =>
      projectBattleArmorDefinition({ ...base, armorPerTrooper: -1 }),
    ).toThrow(TypeError);
    expect(() =>
      projectBattleArmorDefinition({ ...base, squadSize: 0 }),
    ).toThrow(TypeError);

    // Invalid clanExoWithoutHarJel on non-exoskeleton
    expect(() =>
      projectBattleArmorDefinition({
        ...base,
        isExoskeleton: false,
        clanExoWithoutHarJel: true,
      }),
    ).toThrow(TypeError);

    // Duplicate sourceRow rejected
    const mapped = mapBattleArmorDefinitionToState(doc);
    expect(() =>
      serializeCustomSmallUnitState(
        {
          ...mapped,
          equipment: mapped.equipment.map((m, i) =>
            i === 1 ? { ...m, sourceRow: 0 } : m,
          ),
        },
        saveIdentity(mapped),
      ),
    ).toThrow(/source equipment row/);
  });
});
