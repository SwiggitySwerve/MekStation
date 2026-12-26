/**
 * End-to-end numeric round-trip regression tests for Battle Armor and Infantry.
 *
 * Exercises the production pipeline end-to-end without mocks or stubs:
 *   pinned BLK -> BlkParserService + native handler
 *              -> importBLKDefinition (UnitContract via loadUnitDefinition)
 *              -> editor mapper + Zustand store (unaltered & live mutation)
 *              -> serializeCustomSmallUnitState -> loadUnitDefinition reopen
 *              -> BlkExportService.export -> BlkParserService + native handler + importBLKDefinition
 *
 * Pinned authority (`config/reference-policy/derivation.json` goalPins):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import type { IUnitContract } from '@/types/contracts';
import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';
import type { InfantryState } from '@/unit-editor/infantryState';

import {
  getBlkExportService,
  type ExportableBlkUnit,
} from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import {
  diffNumericTerms,
  firstChangedTerm,
  getPinnedBattleArmorFixture,
  getPinnedInfantryFixture,
  sha256Hex,
} from '@/services/units/__tests__/personnelNumericRoundTrip.fixtures';
import { createBattleArmorHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  isDefinitionForFamily,
  type UnitDefinitionForFamily,
} from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { Era } from '@/types/temporal/Era';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import {
  calculatePlatoonStrength,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';
import { calculateBattleArmorBVFromUnit } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import { deriveBattleArmorSourceMass } from '@/utils/construction/battlearmor/sourceMassAdapter';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { calculateInfantryBVFromUnit } from '@/utils/construction/infantry/infantryBVAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';
import { tonnageDifference } from '@/utils/physical/tonnage';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

const blkParser = new BlkParserService();
const blkExporter = getBlkExportService();

function parseBlkOrThrow(blkText: string) {
  const parsed = blkParser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function exportBlkOrThrow(unit: ExportableBlkUnit): string {
  const exported = blkExporter.export(unit);
  if (!exported.success || !exported.content) {
    throw new Error(`BLK export failed: ${exported.errors.join('; ')}`);
  }
  return exported.content;
}

async function importBlkOrThrow<F extends UnitFamily>(
  blkText: string,
  family: F,
): Promise<UnitDefinitionForFamily<F>> {
  const imported = await importBLKDefinition(blkText);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily(family, imported.data.definition)) {
    throw new Error(
      `Expected ${family} definition, got ${imported.data.definition.unitType}`,
    );
  }
  return imported.data.definition;
}

async function reopenCustomDefinition<F extends UnitFamily>(
  saved: IUnitContract,
  family: F,
): Promise<UnitDefinitionForFamily<F>> {
  const loaded = await loadUnitDefinition(
    { read: async () => saved },
    { source: 'custom', family, id: saved.id },
  );
  if (!loaded.success) {
    throw new Error(`loadUnitDefinition reopen failed: ${loaded.error}`);
  }
  if (!isDefinitionForFamily(family, loaded.definition)) {
    throw new Error(
      `Expected reopened ${family} definition, got ${loaded.definition.unitType}`,
    );
  }
  return loaded.definition;
}

function battleArmorSaveIdentity(state: BattleArmorState, id: string) {
  return {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.JIHAD,
  };
}

function infantrySaveIdentity(state: InfantryState, id: string) {
  return {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.JIHAD,
  };
}

describe('Personnel end-to-end numeric round-trip regression (Battle Armor & Infantry)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Battle Armor — Clan BA (Clan Med BA Volk Sqd4)', () => {
    const fixture = getPinnedBattleArmorFixture(
      'Clan Med BA (Volk) (Sqd4).blk',
    );

    // Pinned MegaMek 48fcb2f64:
    // - TestBattleArmor.java:72-90,187-238,435-525,1170-1314 (structure, armor, equipment, squad mass)
    // - ArmorType.java:1459,1466 (Clan Standard BA armor = 0.025 t/pt)
    // - BattleArmor.java:79-91,653-658,1200-1201,1791-1828 (Point, armor points, class weight, manipulators)
    // - BattleArmorBVCalculator.java:84-111,133-160,193-204,257-278 (defense, offense, squad multiplier)
    // - BLKBattleArmorFile.java:64-255; BLKFile.java:404,469,1039-1059,1499-1535
    it('preserves exact per-trooper mass terms, squad tonnage, material BV, and counts across unaltered import, custom reopen, and BLK export/reparse', async () => {
      expect(sha256Hex(fixture.blk)).toBe(fixture.sha256);

      // 1. Source BLK -> BlkParserService + BattleArmorUnitHandler + source owners
      const sourceDoc = parseBlkOrThrow(fixture.blk);
      const handler = createBattleArmorHandler();
      const sourceParsed = handler.parse(sourceDoc);
      if (!sourceParsed.success) {
        throw new Error(sourceParsed.error.errors.join('; '));
      }
      const sourceUnit = sourceParsed.data.unit;
      const sourceMass = deriveBattleArmorSourceMass(sourceDoc);
      const sourceBV = calculateBattleArmorBVFromUnit(sourceUnit);

      // Independent physical expectations from pinned MegaMek formulas:
      // Clan Medium biped (weightclass 2 -> 1.0t limit), 4 troopers -> weightDesign = 4.0t
      // Structure = Clan Medium 0.250t + 0 extra walk + Jump 3 * 0.050t = 0.400t
      // Armor = 9 pts * 0.025t (Clan Standard BA) = 0.225t; squad armorPoints = 9 * 4 = 36
      // MiscEquip = BAJumpBooster (0.125t) + BASearchlight (0.005t) + BABasicManipulator (0t) + BAHeavyBattleClaw (0.020t) = 0.150t
      // Weapons = CLBAERMicroLaser (0.150t) + CLBASRM3 (OS) (0.060t) = 0.210t; Ammo = 0t
      // Trooper total = 0.985t -> 4-trooper squad exact/rounded = 3.940t
      expect(sourceMass.unavailable).toBeUndefined();
      expect(sourceMass.unresolved).toEqual([]);
      expect(sourceMass.troopers).toHaveLength(4);
      expect(sourceMass.quantities.weightDesign).toBe(4);
      expect(sourceMass.quantities.armorPoints).toBe(36);
      expect(sourceMass.troopers[0].getWeightStructure).toBeCloseTo(0.4, 9);
      expect(sourceMass.troopers[0].getWeightArmor).toBeCloseTo(0.225, 9);
      expect(sourceMass.troopers[0].getWeightMisc).toBe(0);
      expect(sourceMass.troopers[0].getWeightMiscEquip).toBeCloseTo(0.15, 9);
      expect(sourceMass.troopers[0].getWeightWeapon).toBeCloseTo(0.21, 9);
      expect(sourceMass.troopers[0].getWeightAmmo).toBe(0);
      expect(sourceMass.troopers[0].total).toBeCloseTo(0.985, 9);
      expect(sourceMass.weightTotal).toBeCloseTo(3.94, 9);
      expect(sourceMass.roundedTotal).toBeCloseTo(3.94, 9);

      // 2. Production import -> UnitContract -> editor state -> store
      const importedDef = await importBlkOrThrow(fixture.blk, 'battlearmor');
      expect(calculateUnitBV(importedDef)).toBe(sourceBV.final);

      const initialState = mapBattleArmorDefinitionToState(importedDef);
      const store = createBattleArmorStore(initialState);
      const unalteredState = store.getState();

      expect(unalteredState.squadSize).toBe(4);
      expect(unalteredState.weightClass).toBe(BattleArmorWeightClass.MEDIUM);
      expect(unalteredState.chassisType).toBe(BattleArmorChassisType.BIPED);
      expect(unalteredState.weightPerTrooper).toBe(985);
      expect(unalteredState.armorPerTrooper).toBe(9);
      expect(unalteredState.groundMP).toBe(1);
      expect(unalteredState.jumpMP).toBe(3);
      expect(unalteredState.umuMP).toBe(0);
      expect(unalteredState.leftManipulator).toBe(ManipulatorType.HEAVY_BATTLE);
      expect(unalteredState.rightManipulator).toBe(ManipulatorType.BASIC);
      expect(unalteredState.equipment).toHaveLength(
        sourceUnit.equipment.length,
      );
      expect(unalteredState.bvBreakdown?.final).toBe(sourceBV.final);
      // BattleArmorBVCalculator.java:257-278: 1 internal + 9 * 2.5 = 23.5
      expect(unalteredState.bvBreakdown?.perTrooper.defensive.armorBV).toBe(
        23.5,
      );

      // 3. Custom serializer -> loadUnitDefinition reopen -> store
      const savedDef = serializeCustomSmallUnitState(
        unalteredState,
        battleArmorSaveIdentity(unalteredState, 'custom-ba-volk-unaltered'),
      );
      expect(calculateUnitBV(savedDef)).toBe(sourceBV.final);

      const reopenedDef = await reopenCustomDefinition(savedDef, 'battlearmor');
      expect(calculateUnitBV(reopenedDef)).toBe(sourceBV.final);

      const reopenedState = createBattleArmorStore(
        mapBattleArmorDefinitionToState(reopenedDef),
      ).getState();
      expect(reopenedState.squadSize).toBe(4);
      expect(reopenedState.armorPerTrooper).toBe(9);
      expect(reopenedState.leftManipulator).toBe(ManipulatorType.HEAVY_BATTLE);
      expect(reopenedState.rightManipulator).toBe(ManipulatorType.BASIC);
      expect(reopenedState.equipment).toHaveLength(sourceUnit.equipment.length);
      expect(reopenedState.bvBreakdown?.final).toBe(sourceBV.final);

      // 4. Real BLK export -> BlkParserService + BattleArmorUnitHandler + importBLKDefinition
      const exportedBlk = exportBlkOrThrow(reopenedState);
      expect(exportedBlk).toContain('<Point Equipment>');
      expect(exportedBlk).not.toContain('<Squad Equipment>');

      const reparsedDoc = parseBlkOrThrow(exportedBlk);
      const reparsedMass = deriveBattleArmorSourceMass(reparsedDoc);
      const reparsedHandler = handler.parse(reparsedDoc);
      if (!reparsedHandler.success) {
        throw new Error(reparsedHandler.error.errors.join('; '));
      }
      const reparsedUnit = reparsedHandler.data.unit;
      const reparsedBV = calculateBattleArmorBVFromUnit(reparsedUnit);
      const reimportedDef = await importBlkOrThrow(exportedBlk, 'battlearmor');

      // Zero term drift across every additive mass term
      expect(
        firstChangedTerm(sourceMass.terms, reparsedMass.terms),
      ).toBeUndefined();
      expect(diffNumericTerms(sourceMass.terms, reparsedMass.terms)).toEqual(
        [],
      );

      // Completed tonnage compared through tonnageDifference
      expect(
        tonnageDifference(reparsedMass.weightTotal!, sourceMass.weightTotal!),
      ).toBe(0);
      expect(
        tonnageDifference(reparsedMass.roundedTotal!, sourceMass.roundedTotal!),
      ).toBe(0);
      expect(
        tonnageDifference(
          reparsedMass.quantities.weightDesign!,
          sourceMass.quantities.weightDesign!,
        ),
      ).toBe(0);

      // Count & material BV invariants
      expect(reparsedMass.quantities.armorPoints).toBe(36);
      expect(reparsedMass.troopers).toHaveLength(4);
      expect(reparsedUnit.squadSize).toBe(sourceUnit.squadSize);
      expect(reparsedUnit.armorPerTrooper).toBe(sourceUnit.armorPerTrooper);
      expect(reparsedUnit.leftManipulator).toBe(sourceUnit.leftManipulator);
      expect(reparsedUnit.rightManipulator).toBe(sourceUnit.rightManipulator);
      expect(reparsedUnit.equipment).toHaveLength(sourceUnit.equipment.length);
      expect(reparsedBV.perTrooper.defensive.armorBV).toBe(
        sourceBV.perTrooper.defensive.armorBV,
      );
      expect(reparsedBV.perTrooper.offensive.total).toBeCloseTo(
        sourceBV.perTrooper.offensive.total,
        6,
      );
      expect(reparsedBV.final).toBe(sourceBV.final);
      expect(calculateUnitBV(reimportedDef)).toBe(sourceBV.final);
    });

    it('propagates a single live armor mutation (9 -> 8 pts/trooper) with exact -0.025 t/trooper (-0.10 t squad) and material BV deltas through reopen and BLK export/reparse', async () => {
      const sourceDoc = parseBlkOrThrow(fixture.blk);
      const handler = createBattleArmorHandler();
      const sourceUnit = handler.parse(sourceDoc).data!.unit;
      const sourceMass = deriveBattleArmorSourceMass(sourceDoc);
      const sourceBV = calculateBattleArmorBVFromUnit(sourceUnit);

      const importedDef = await importBlkOrThrow(fixture.blk, 'battlearmor');
      const store = createBattleArmorStore(
        mapBattleArmorDefinitionToState(importedDef),
      );

      // Single live mutation: reduce armorPerTrooper 9 -> 8
      store.getState().setArmorPerTrooper(8);
      const editedState = store.getState();

      expect(editedState.armorPerTrooper).toBe(8);
      expect(editedState.weightPerTrooper).toBe(960);
      expect(editedState.squadSize).toBe(4);
      // BattleArmorBVCalculator.java:257-278: 1 internal + 8 * 2.5 = 21 (-2.5 raw armor BV)
      expect(editedState.bvBreakdown?.perTrooper.defensive.armorBV).toBe(21);
      expect(
        editedState.bvBreakdown!.perTrooper.defensive.total -
          sourceBV.perTrooper.defensive.total,
      ).toBeCloseTo(
        -2.5 * (sourceBV.perTrooper.defensive.defensiveFactor ?? 1),
        6,
      );
      expect(editedState.bvBreakdown?.final).toBeLessThan(sourceBV.final);
      const expectedMutatedBV = editedState.bvBreakdown!.final;

      // Custom serialize -> reopen -> store
      const savedDef = serializeCustomSmallUnitState(
        editedState,
        battleArmorSaveIdentity(editedState, 'custom-ba-volk-armor8'),
      );
      expect(calculateUnitBV(savedDef)).toBe(expectedMutatedBV);

      const reopenedDef = await reopenCustomDefinition(savedDef, 'battlearmor');
      expect(calculateUnitBV(reopenedDef)).toBe(expectedMutatedBV);

      const reopenedState = createBattleArmorStore(
        mapBattleArmorDefinitionToState(reopenedDef),
      ).getState();
      expect(reopenedState.armorPerTrooper).toBe(8);
      expect(reopenedState.bvBreakdown?.final).toBe(expectedMutatedBV);

      // Real BLK export -> reparse -> mass & BV owners
      const exportedBlk = exportBlkOrThrow(reopenedState);
      const reparsedDoc = parseBlkOrThrow(exportedBlk);
      const reparsedMass = deriveBattleArmorSourceMass(reparsedDoc);
      const reparsedUnit = handler.parse(reparsedDoc).data!.unit;
      const reparsedBV = calculateBattleArmorBVFromUnit(reparsedUnit);
      const reimportedDef = await importBlkOrThrow(exportedBlk, 'battlearmor');

      // First changed term must be trooper.0.getWeightArmor (0.225t -> 0.200t, -0.025t Clan Standard BA)
      const firstDiff = firstChangedTerm(sourceMass.terms, reparsedMass.terms);
      expect(firstDiff?.key).toBe('trooper.0.getWeightArmor');
      expect(firstDiff?.before).toBeCloseTo(0.225, 9);
      expect(firstDiff?.after).toBeCloseTo(0.2, 9);

      // Only getWeightArmor (and any rounding residual) may change; structure/misc/weapons/ammo stay invariant
      for (let i = 0; i < 4; i++) {
        expect(reparsedMass.troopers[i].getWeightStructure).toBeCloseTo(
          sourceMass.troopers[i].getWeightStructure,
          9,
        );
        expect(reparsedMass.troopers[i].getWeightArmor).toBeCloseTo(0.2, 9);
        expect(reparsedMass.troopers[i].getWeightMisc).toBe(
          sourceMass.troopers[i].getWeightMisc,
        );
        expect(reparsedMass.troopers[i].getWeightMiscEquip).toBeCloseTo(
          sourceMass.troopers[i].getWeightMiscEquip,
          9,
        );
        expect(reparsedMass.troopers[i].getWeightWeapon).toBeCloseTo(
          sourceMass.troopers[i].getWeightWeapon,
          9,
        );
        expect(reparsedMass.troopers[i].getWeightAmmo).toBeCloseTo(
          sourceMass.troopers[i].getWeightAmmo,
          9,
        );
      }

      // Completed squad tonnage changes by exactly -4 * 0.025t = -0.10t via tonnageDifference
      expect(
        tonnageDifference(reparsedMass.weightTotal!, sourceMass.weightTotal!),
      ).toBe(-0.1);
      expect(
        tonnageDifference(reparsedMass.roundedTotal!, sourceMass.roundedTotal!),
      ).toBe(-0.1);
      expect(
        tonnageDifference(
          reparsedMass.quantities.weightDesign!,
          sourceMass.quantities.weightDesign!,
        ),
      ).toBe(0);

      // Count & material BV invariants
      expect(reparsedMass.quantities.armorPoints).toBe(32);
      expect(reparsedUnit.squadSize).toBe(4);
      expect(reparsedUnit.armorPerTrooper).toBe(8);
      expect(reparsedUnit.equipment).toHaveLength(sourceUnit.equipment.length);
      expect(reparsedBV.perTrooper.defensive.armorBV).toBe(21);
      expect(reparsedBV.perTrooper.offensive.total).toBeCloseTo(
        sourceBV.perTrooper.offensive.total,
        6,
      );
      expect(reparsedBV.final).toBe(expectedMutatedBV);
      expect(calculateUnitBV(reimportedDef)).toBe(expectedMutatedBV);
    });
  });

  describe('Battle Armor — Quad Turret BA (Fenrir BA [ERML] Sqd4)', () => {
    const fixture = getPinnedBattleArmorFixture('Fenrir BA [ERML] (Sqd4).blk');

    // Pinned MegaMek 48fcb2f64:
    // - BLKBattleArmorFile.java:146-156 (<turret>Modular:3</turret>)
    // - TestBattleArmor.java:72-90,435-453 (IS Assault quad: 0.55t + (4-2)*0.16t = 0.87t structure;
    //   turret Modular:3 = 3*0.01 + 0.03 + 0.02 = 0.08t getWeightMisc)
    // - ArmorType.java:1430,1443 (IS Standard BA = 0.050t/pt * 5 = 0.250t)
    it('preserves quad modular turret mass term (0.08t/trooper, 8.00t squad) and material BV across unaltered import, custom reopen, and BLK export/reparse', async () => {
      expect(sha256Hex(fixture.blk)).toBe(fixture.sha256);

      const sourceDoc = parseBlkOrThrow(fixture.blk);
      const handler = createBattleArmorHandler();
      const sourceParsed = handler.parse(sourceDoc);
      if (!sourceParsed.success) {
        throw new Error(sourceParsed.error.errors.join('; '));
      }
      const sourceUnit = sourceParsed.data.unit;
      const sourceMass = deriveBattleArmorSourceMass(sourceDoc);
      const sourceBV = calculateBattleArmorBVFromUnit(sourceUnit);

      expect(sourceMass.unavailable).toBeUndefined();
      expect(sourceMass.unresolved).toEqual([]);
      expect(sourceMass.troopers).toHaveLength(4);
      expect(sourceMass.quantities.weightDesign).toBe(8);
      expect(sourceMass.quantities.armorPoints).toBe(20);
      expect(sourceMass.troopers[0].getWeightStructure).toBeCloseTo(0.87, 9);
      expect(sourceMass.troopers[0].getWeightArmor).toBeCloseTo(0.25, 9);
      expect(sourceMass.troopers[0].getWeightMisc).toBeCloseTo(0.08, 9);
      expect(sourceMass.troopers[0].getWeightWeapon).toBeCloseTo(0.8, 9);
      expect(sourceMass.troopers[0].total).toBeCloseTo(2, 9);
      expect(sourceMass.weightTotal).toBeCloseTo(8, 9);

      const importedDef = await importBlkOrThrow(fixture.blk, 'battlearmor');
      expect(calculateUnitBV(importedDef)).toBe(sourceBV.final);

      const unalteredState = createBattleArmorStore(
        mapBattleArmorDefinitionToState(importedDef),
      ).getState();
      expect(unalteredState.chassisType).toBe(BattleArmorChassisType.QUAD);
      expect(unalteredState.weightClass).toBe(BattleArmorWeightClass.ASSAULT);
      expect(unalteredState.bvBreakdown?.final).toBe(sourceBV.final);

      const savedDef = serializeCustomSmallUnitState(
        unalteredState,
        battleArmorSaveIdentity(unalteredState, 'custom-ba-fenrir-unaltered'),
      );
      const reopenedDef = await reopenCustomDefinition(savedDef, 'battlearmor');
      const reopenedState = createBattleArmorStore(
        mapBattleArmorDefinitionToState(reopenedDef),
      ).getState();

      const exportedBlk = exportBlkOrThrow(reopenedState);
      const reparsedDoc = parseBlkOrThrow(exportedBlk);
      const reparsedMass = deriveBattleArmorSourceMass(reparsedDoc);
      const reparsedUnit = handler.parse(reparsedDoc).data!.unit;
      const reparsedBV = calculateBattleArmorBVFromUnit(reparsedUnit);
      const reimportedDef = await importBlkOrThrow(exportedBlk, 'battlearmor');

      // Regression guard: raw-BLK import must retain <turret>Modular:3</turret> so
      // getWeightMisc stays 0.08t/trooper and squad tonnage stays 8.00t.
      expect(
        firstChangedTerm(sourceMass.terms, reparsedMass.terms),
      ).toBeUndefined();
      expect(
        tonnageDifference(reparsedMass.weightTotal!, sourceMass.weightTotal!),
      ).toBe(0);
      expect(
        tonnageDifference(reparsedMass.roundedTotal!, sourceMass.roundedTotal!),
      ).toBe(0);
      expect(reparsedMass.quantities.armorPoints).toBe(20);
      expect(reparsedBV.final).toBe(sourceBV.final);
      expect(calculateUnitBV(reimportedDef)).toBe(sourceBV.final);
    });
  });

  describe('Infantry — Field-Gun Motorized Infantry (Field Gun Platoon AFFS Motorized AC10 3067+)', () => {
    const fixture = getPinnedInfantryFixture(
      'Field Gun Platoon (AFFS) (Motorized AC10 3067+).blk',
    );

    // Pinned MegaMek 48fcb2f64:
    // - TestInfantry.java:538-553,565-674 (Motorized 0.195 t/trooper, field guns, ammo, ceilToHalfTon)
    // - TestEntity.java:355-357,993-1003; Entity.java:1196 (0 original armor points)
    // - ConvInfantry.java:1297-1334,2066-2068,2683-2685; BLKInfantryFile.java:78-116,229-260
    // - InfantryBVCalculator.java:58-318 (structureBV = troopers * 1.5 * divisor, field gun + ammo BV)
    it('preserves exact trooper/field-gun/ammo mass terms, platoon tonnage, material BV, and counts across unaltered import, custom reopen, and BLK export/reparse', async () => {
      expect(sha256Hex(fixture.blk)).toBe(fixture.sha256);

      // 1. Source BLK -> BlkParserService + InfantryUnitHandler + source owners
      const sourceDoc = parseBlkOrThrow(fixture.blk);
      const handler = createInfantryHandler();
      const sourceParsed = handler.parse(sourceDoc);
      if (!sourceParsed.success) {
        throw new Error(sourceParsed.error.errors.join('; '));
      }
      const sourceUnit = sourceParsed.data.unit;
      const sourceMass = computeInfantrySourceConstruction(sourceDoc);
      const sourceBV = calculateInfantryBVFromUnit(sourceUnit);

      // Independent physical expectations from pinned MegaMek formulas:
      // 4 squads * 7 troopers = 28 Motorized troopers * 0.195t = 5.46t
      // + 2 * Autocannon/10 (12t each) + 2 * IS Ammo AC/10 (1t each) = 26.0t -> 31.46t exact, 31.5t rounded/design
      expect(sourceMass.available).toBe(true);
      if (!sourceMass.available) return;
      expect(sourceMass.terms['trooper.base']).toBeCloseTo(5.46, 9);
      expect(sourceMass.terms['fieldWeapon.0']).toBe(12);
      expect(sourceMass.terms['fieldWeapon.1']).toBe(12);
      expect(sourceMass.terms['ammo.0']).toBe(1);
      expect(sourceMass.terms['ammo.1']).toBe(1);
      expect(sourceMass.weightExact).toBeCloseTo(31.46, 9);
      expect(sourceMass.weightRounded).toBe(31.5);
      expect(sourceMass.weightDesign).toBe(31.5);
      expect(sourceMass.armorPoints).toBe(0);
      // Fed Suns Infantry Kit (3067+) divisor = 2.0 -> structureBV = 28 * 1.5 * 2 = 84
      expect(sourceBV.structureBV).toBeCloseTo(84, 6);
      expect(sourceBV.fieldGunWeaponBV).toBeGreaterThan(0);
      expect(sourceBV.fieldGunAmmoBV).toBeGreaterThan(0);

      // 2. Production import -> UnitContract -> editor state -> store
      const importedDef = await importBlkOrThrow(fixture.blk, 'infantry');
      expect(calculateUnitBV(importedDef)).toBe(sourceBV.final);

      const mapped = mapInfantryDefinition(importedDef);
      const initialState: InfantryState = {
        ...createDefaultInfantryState(mapped),
        ...mapped,
      };
      const store = createInfantryStore(initialState);
      const unalteredState = store.getState();

      expect(unalteredState.squadSize).toBe(7);
      expect(unalteredState.numberOfSquads).toBe(4);
      expect(calculatePlatoonStrength(unalteredState)).toBe(28);
      expect(unalteredState.fieldGuns).toHaveLength(2);
      expect(unalteredState.damageDivisor).toBe(2);
      expect(unalteredState.bvBreakdown?.final).toBe(sourceBV.final);
      expect(unalteredState.bvBreakdown?.structureBV).toBeCloseTo(84, 6);

      // 3. Custom serializer -> loadUnitDefinition reopen -> store
      const savedDef = serializeCustomSmallUnitState(
        unalteredState,
        infantrySaveIdentity(unalteredState, 'custom-inf-ac10-unaltered'),
      );
      expect(calculateUnitBV(savedDef)).toBe(sourceBV.final);

      const reopenedDef = await reopenCustomDefinition(savedDef, 'infantry');
      expect(calculateUnitBV(reopenedDef)).toBe(sourceBV.final);

      const reopenedMapped = mapInfantryDefinition(reopenedDef);
      const reopenedState = createInfantryStore({
        ...createDefaultInfantryState(reopenedMapped),
        ...reopenedMapped,
      }).getState();
      expect(reopenedState.squadSize).toBe(7);
      expect(reopenedState.numberOfSquads).toBe(4);
      expect(reopenedState.fieldGuns).toHaveLength(2);
      expect(reopenedState.bvBreakdown?.final).toBe(sourceBV.final);

      // 4. Real BLK export -> BlkParserService + InfantryUnitHandler + importBLKDefinition
      const exportedBlk = exportBlkOrThrow(reopenedState);
      expect(exportedBlk).toContain('<motion_type>\nMotorized\n</motion_type>');
      expect(exportedBlk).toContain('<Field Guns Equipment>');

      const reparsedDoc = parseBlkOrThrow(exportedBlk);
      const reparsedMass = computeInfantrySourceConstruction(reparsedDoc);
      const reparsedHandler = handler.parse(reparsedDoc);
      if (!reparsedHandler.success) {
        throw new Error(reparsedHandler.error.errors.join('; '));
      }
      const reparsedUnit = reparsedHandler.data.unit;
      const reparsedBV = calculateInfantryBVFromUnit(reparsedUnit);
      const reimportedDef = await importBlkOrThrow(exportedBlk, 'infantry');

      expect(reparsedMass.available).toBe(true);
      if (!reparsedMass.available) return;

      // Zero term drift across trooper, field gun, and ammo mass terms
      expect(
        firstChangedTerm(sourceMass.terms, reparsedMass.terms),
      ).toBeUndefined();
      expect(diffNumericTerms(sourceMass.terms, reparsedMass.terms)).toEqual(
        [],
      );

      // Completed tonnage compared through tonnageDifference
      expect(
        tonnageDifference(reparsedMass.weightExact, sourceMass.weightExact),
      ).toBe(0);
      expect(
        tonnageDifference(reparsedMass.weightRounded, sourceMass.weightRounded),
      ).toBe(0);
      expect(
        tonnageDifference(reparsedMass.weightDesign, sourceMass.weightDesign),
      ).toBe(0);

      // Count & material BV invariants
      expect(reparsedUnit.squadSize).toBe(7);
      expect(reparsedUnit.numberOfSquads).toBe(4);
      expect(reparsedUnit.platoonStrength).toBe(28);
      expect(reparsedUnit.fieldGuns).toHaveLength(2);
      expect(reparsedUnit.damageDivisor).toBe(2);
      expect(reparsedBV.structureBV).toBeCloseTo(84, 6);
      expect(reparsedBV.fieldGunWeaponBV).toBe(sourceBV.fieldGunWeaponBV);
      expect(reparsedBV.fieldGunAmmoBV).toBe(sourceBV.fieldGunAmmoBV);
      expect(reparsedBV.final).toBe(sourceBV.final);
      expect(calculateUnitBV(reimportedDef)).toBe(sourceBV.final);
    });

    it('propagates a single live squad-size mutation (7 -> 6 troopers/squad) with exact -0.78 t exact / -0.50 t rounded mass and material BV deltas through reopen and BLK export/reparse', async () => {
      const sourceDoc = parseBlkOrThrow(fixture.blk);
      const handler = createInfantryHandler();
      const sourceUnit = handler.parse(sourceDoc).data!.unit;
      const sourceMass = computeInfantrySourceConstruction(sourceDoc);
      const sourceBV = calculateInfantryBVFromUnit(sourceUnit);
      if (!sourceMass.available) {
        throw new Error(sourceMass.reason);
      }

      const importedDef = await importBlkOrThrow(fixture.blk, 'infantry');
      const mapped = mapInfantryDefinition(importedDef);
      const store = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      });

      // Single live mutation: reduce squadSize 7 -> 6 (platoon 28 -> 24 troopers)
      store.getState().setSquadSize(6);
      const editedState = store.getState();

      expect(editedState.squadSize).toBe(6);
      expect(editedState.numberOfSquads).toBe(4);
      expect(calculatePlatoonStrength(editedState)).toBe(24);
      expect(editedState.fieldGuns).toHaveLength(2);
      // InfantryBVCalculator.java:58-65: 24 * 1.5 * 2 = 72 (down from 84 by 12)
      expect(editedState.bvBreakdown?.structureBV).toBeCloseTo(72, 6);
      expect(
        editedState.bvBreakdown!.defensiveBV - sourceBV.defensiveBV,
      ).toBeCloseTo(-12 * (sourceBV.defensiveFactor ?? 1), 6);
      expect(editedState.bvBreakdown?.fieldGunWeaponBV).toBe(
        sourceBV.fieldGunWeaponBV,
      );
      expect(editedState.bvBreakdown?.fieldGunAmmoBV).toBe(
        sourceBV.fieldGunAmmoBV,
      );
      expect(editedState.bvBreakdown?.final).toBeLessThan(sourceBV.final);
      const expectedMutatedBV = editedState.bvBreakdown!.final;

      // Custom serialize -> reopen -> store
      const savedDef = serializeCustomSmallUnitState(
        editedState,
        infantrySaveIdentity(editedState, 'custom-inf-ac10-sq6'),
      );
      expect(calculateUnitBV(savedDef)).toBe(expectedMutatedBV);

      const reopenedDef = await reopenCustomDefinition(savedDef, 'infantry');
      expect(calculateUnitBV(reopenedDef)).toBe(expectedMutatedBV);

      const reopenedMapped = mapInfantryDefinition(reopenedDef);
      const reopenedState = createInfantryStore({
        ...createDefaultInfantryState(reopenedMapped),
        ...reopenedMapped,
      }).getState();
      expect(reopenedState.squadSize).toBe(6);
      expect(reopenedState.numberOfSquads).toBe(4);
      expect(reopenedState.fieldGuns).toHaveLength(2);
      expect(reopenedState.bvBreakdown?.final).toBe(expectedMutatedBV);

      // Real BLK export -> reparse -> mass & BV owners
      const exportedBlk = exportBlkOrThrow(reopenedState);
      const reparsedDoc = parseBlkOrThrow(exportedBlk);
      const reparsedMass = computeInfantrySourceConstruction(reparsedDoc);
      const reparsedUnit = handler.parse(reparsedDoc).data!.unit;
      const reparsedBV = calculateInfantryBVFromUnit(reparsedUnit);
      const reimportedDef = await importBlkOrThrow(exportedBlk, 'infantry');

      expect(reparsedMass.available).toBe(true);
      if (!reparsedMass.available) return;

      // First changed term must be trooper.base (5.46t -> 4.68t, exact -0.78t); field weapons & ammo unchanged
      const diffs = diffNumericTerms(sourceMass.terms, reparsedMass.terms);
      expect(diffs).toHaveLength(1);
      expect(diffs[0].key).toBe('trooper.base');
      expect(diffs[0].before).toBeCloseTo(5.46, 9);
      expect(diffs[0].after).toBeCloseTo(4.68, 9);
      expect(reparsedMass.terms['fieldWeapon.0']).toBe(12);
      expect(reparsedMass.terms['fieldWeapon.1']).toBe(12);
      expect(reparsedMass.terms['ammo.0']).toBe(1);
      expect(reparsedMass.terms['ammo.1']).toBe(1);

      // Completed tonnage deltas via tonnageDifference:
      // 30.68 - 31.46 = -0.78t exact; 31.0 - 31.5 = -0.50t rounded & design
      expect(
        tonnageDifference(reparsedMass.weightExact, sourceMass.weightExact),
      ).toBe(-0.78);
      expect(
        tonnageDifference(reparsedMass.weightRounded, sourceMass.weightRounded),
      ).toBe(-0.5);
      expect(
        tonnageDifference(reparsedMass.weightDesign, sourceMass.weightDesign),
      ).toBe(-0.5);

      // Count & material BV invariants
      expect(reparsedUnit.squadSize).toBe(6);
      expect(reparsedUnit.numberOfSquads).toBe(4);
      expect(reparsedUnit.platoonStrength).toBe(24);
      expect(reparsedUnit.fieldGuns).toHaveLength(2);
      expect(reparsedUnit.damageDivisor).toBe(2);
      expect(reparsedBV.structureBV).toBeCloseTo(72, 6);
      expect(reparsedBV.fieldGunWeaponBV).toBe(sourceBV.fieldGunWeaponBV);
      expect(reparsedBV.fieldGunAmmoBV).toBe(sourceBV.fieldGunAmmoBV);
      expect(reparsedBV.final).toBe(expectedMutatedBV);
      expect(calculateUnitBV(reimportedDef)).toBe(expectedMutatedBV);
    });
  });

  describe('Infantry — Beast-Mounted Infantry (Beast Infantry Hipposaur Auto-Rifle/Auto-Cannon)', () => {
    const fixture = getPinnedInfantryFixture(
      'Beast Infantry (Hipposaur)(Auto-Rifle_Auto-Cannon).blk',
    );

    // Pinned MegaMek 48fcb2f64:
    // - InfantryMount.java:46-53,263-308 (Hipposaur: MONSTROUS, 4 troops/creature, 35.5t, divisor 4.0)
    // - TestInfantry.java:584-596 ((35.5 + 0.2 * 2) * 4 = 143.6t exact, 144.0t rounded/design)
    // - ConvInfantry.java:1297-1334 (Environment Suit, Hostile 2.0 * Hipposaur 4.0 = 8.0 damage divisor)
    // - BLKInfantryFile.java:98-99 (Beast:Hipposaur motion_type)
    it('preserves beast mount mass terms, 143.6t/144.0t tonnage, damage divisor 8.0, and material BV across unaltered import, custom reopen, and BLK export/reparse', async () => {
      expect(sha256Hex(fixture.blk)).toBe(fixture.sha256);

      const sourceDoc = parseBlkOrThrow(fixture.blk);
      const handler = createInfantryHandler();
      const sourceParsed = handler.parse(sourceDoc);
      if (!sourceParsed.success) {
        throw new Error(sourceParsed.error.errors.join('; '));
      }
      const sourceUnit = sourceParsed.data.unit;
      const sourceMass = computeInfantrySourceConstruction(sourceDoc);
      const sourceBV = calculateInfantryBVFromUnit(sourceUnit);

      expect(sourceMass.available).toBe(true);
      if (!sourceMass.available) return;
      expect(sourceMass.terms['mount.weight']).toBeCloseTo(142, 9);
      expect(sourceMass.terms['mount.trooperGear']).toBeCloseTo(1.6, 9);
      expect(sourceMass.weightExact).toBeCloseTo(143.6, 9);
      expect(sourceMass.weightRounded).toBe(144);
      expect(sourceMass.weightDesign).toBe(144);
      expect(sourceUnit.damageDivisor).toBe(8);

      const importedDef = await importBlkOrThrow(fixture.blk, 'infantry');
      expect(calculateUnitBV(importedDef)).toBe(sourceBV.final);

      const mapped = mapInfantryDefinition(importedDef);
      const unalteredState = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      }).getState();
      expect(unalteredState.damageDivisor).toBe(8);
      expect(unalteredState.bvBreakdown?.final).toBe(sourceBV.final);

      const savedDef = serializeCustomSmallUnitState(
        unalteredState,
        infantrySaveIdentity(unalteredState, 'custom-inf-hipposaur-unaltered'),
      );
      expect(calculateUnitBV(savedDef)).toBe(sourceBV.final);

      const reopenedDef = await reopenCustomDefinition(savedDef, 'infantry');
      const reopenedMapped = mapInfantryDefinition(reopenedDef);
      const reopenedState = createInfantryStore({
        ...createDefaultInfantryState(reopenedMapped),
        ...reopenedMapped,
      }).getState();
      expect(reopenedState.bvBreakdown?.final).toBe(sourceBV.final);

      // Real BLK export -> reparse -> mass & BV owners
      const exportedBlk = exportBlkOrThrow(reopenedState);
      const reparsedDoc = parseBlkOrThrow(exportedBlk);
      const reparsedMass = computeInfantrySourceConstruction(reparsedDoc);
      const reparsedUnit = handler.parse(reparsedDoc).data!.unit;
      const reparsedBV = calculateInfantryBVFromUnit(reparsedUnit);
      const reimportedDef = await importBlkOrThrow(exportedBlk, 'infantry');

      expect(reparsedMass.available).toBe(true);
      if (!reparsedMass.available) return;

      expect(
        firstChangedTerm(sourceMass.terms, reparsedMass.terms),
      ).toBeUndefined();
      expect(
        tonnageDifference(reparsedMass.weightExact, sourceMass.weightExact),
      ).toBe(0);
      expect(
        tonnageDifference(reparsedMass.weightDesign, sourceMass.weightDesign),
      ).toBe(0);
      expect(reparsedUnit.damageDivisor).toBe(8);
      expect(reparsedBV.final).toBe(sourceBV.final);
      expect(calculateUnitBV(reimportedDef)).toBe(sourceBV.final);
    });
  });
});
