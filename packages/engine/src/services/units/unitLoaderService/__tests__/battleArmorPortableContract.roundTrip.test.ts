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

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  BattleArmorChassisType,
  type ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { projectBattleArmorDefinition } from '../battleArmorDefinitionProjection';
import { UnsupportedUnitConfigurationError } from '../movementConfiguration';
import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';
import {
  readCatalogBA,
  saveIdentity,
  stripEditorWrappers,
  measureState,
} from './battleArmorPortableContract.roundTrip.test-helpers';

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
