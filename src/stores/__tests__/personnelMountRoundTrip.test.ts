/**
 * Focused end-to-end tests for Battle Armor turret and Infantry beast mount
 * handoffs: unaltered native export, changed mounts, removal preserved across
 * save/reopen/export, and explicit refusal of malformed/unspecified mounts.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKBattleArmorFile.java:69-79,146-156`
 * - `BLKFile.java:852-856,1145-1161,1189-1191`
 * - `TestBattleArmor.java:435-453`
 * - `BLKInfantryFile.java:96-111`
 * - `InfantryMount.java:46-53,213-308`
 * - `ConvInfantry.java:1297-1334,1994-2007,2093-2103`
 * - `TestInfantry.java:584-629`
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
  getPinnedBattleArmorFixture,
  getPinnedInfantryFixture,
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
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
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

const baIdentity = (state: BattleArmorState, id: string) => ({
  id,
  chassis: state.chassis,
  variant: state.model,
  era: Era.JIHAD,
});

const infIdentity = (state: InfantryState, id: string) => ({
  id,
  chassis: state.chassis,
  variant: state.model,
  era: Era.JIHAD,
});

describe('Personnel turret and beast mount handoffs — edits, removals, and refusals', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Battle Armor Quad Turret (Fenrir BA [ERML] Sqd4)', () => {
    const fenrir = getPinnedBattleArmorFixture('Fenrir BA [ERML] (Sqd4).blk');

    it('preserves <turret>Modular:3 on direct native handler parse -> BLK export and import contract', async () => {
      const handler = createBattleArmorHandler();
      const sourceDoc = parseBlkOrThrow(fenrir.blk);
      const parsed = handler.parse(sourceDoc);
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));

      expect(parsed.data.unit.hasTurretMount).toBe(true);
      expect(parsed.data.unit.turretSize).toBe(3);
      expect(parsed.data.unit.hasModularTurret).toBe(true);

      const exportedNative = exportBlkOrThrow(parsed.data.unit);
      expect(exportedNative).toContain('<turret>\nModular:3\n</turret>');
      const reparsedMass = deriveBattleArmorSourceMass(
        parseBlkOrThrow(exportedNative),
      );
      expect(reparsedMass.troopers[0].getWeightMisc).toBeCloseTo(0.08, 9);

      const importedDef = await importBlkOrThrow(fenrir.blk, 'battlearmor');
      expect(importedDef.turretSize).toBe(3);
      expect(importedDef.hasModularTurret).toBe(true);
      expect(importedDef.clanChassis).toBe(false);
      expect(importedDef.armor?.sourceTechLevel).toBe(3);
    });

    it('propagates a changed turret mount (Modular:3 -> Standard:2) through save/reopen and BLK export without reverting to librarySource', async () => {
      const importedDef = await importBlkOrThrow(fenrir.blk, 'battlearmor');
      const store = createBattleArmorStore(
        mapBattleArmorDefinitionToState(importedDef),
      );
      expect(store.getState().turretSize).toBe(3);
      expect(store.getState().hasModularTurret).toBe(true);

      // Edit turret from Modular:3 (0.08t/trooper) to Standard:2 (0.05t/trooper)
      store.getState().setTurretSize(2);
      store.getState().setModularTurret(false);
      const edited = store.getState();
      expect(edited.hasTurretMount).toBe(true);
      expect(edited.turretSize).toBe(2);
      expect(edited.hasModularTurret).toBe(false);
      expect(edited.librarySource?.turretSize).toBe(3);

      const saved = serializeCustomSmallUnitState(
        edited,
        baIdentity(edited, 'custom-fenrir-std2'),
      );
      expect(saved.turretSize).toBe(2);
      expect(saved.hasModularTurret).toBe(false);

      const reopenedDef = await reopenCustomDefinition(saved, 'battlearmor');
      const reopened = createBattleArmorStore(
        mapBattleArmorDefinitionToState(reopenedDef),
      ).getState();
      expect(reopened.hasTurretMount).toBe(true);
      expect(reopened.turretSize).toBe(2);
      expect(reopened.hasModularTurret).toBe(false);
      expect(reopened.librarySource).toEqual(importedDef);

      const exported = exportBlkOrThrow(reopened);
      expect(exported).toContain('<turret>\nStandard:2\n</turret>');
      expect(exported).not.toContain('Modular:3');

      const reparsedDoc = parseBlkOrThrow(exported);
      const reparsedMass = deriveBattleArmorSourceMass(reparsedDoc);
      // TestBattleArmor.java:435-448: Standard:2 = 2 * 0.01 + 0.03 = 0.05t/trooper
      expect(reparsedMass.troopers[0].getWeightMisc).toBeCloseTo(0.05, 9);
      expect(tonnageDifference(reparsedMass.weightTotal!, 8)).toBe(-0.12);
    });

    it('preserves turret removal (setTurretMount(false) and Quad -> Biped) across repeated save/reopen and BLK export', async () => {
      const importedDef = await importBlkOrThrow(fenrir.blk, 'battlearmor');
      const store = createBattleArmorStore(
        mapBattleArmorDefinitionToState(importedDef),
      );
      const erml = store
        .getState()
        .equipment.find((eq) => eq.name.startsWith('ISBAERMediumLaser'));
      if (!erml) throw new Error('Expected ISBAERMediumLaser mount');

      store
        .getState()
        .updateEquipmentLocation(erml.id, BattleArmorLocation.BODY);
      store.getState().setTurretMount(false);
      const edited = store.getState();
      expect(edited.hasTurretMount).toBe(false);
      expect(edited.turretSize).toBe(0);
      expect(edited.hasModularTurret).toBe(false);

      const saved = serializeCustomSmallUnitState(
        edited,
        baIdentity(edited, 'custom-fenrir-noturret'),
      );
      expect(saved.turretSize).toBeUndefined();
      expect(saved.hasModularTurret).toBeUndefined();

      const reopenedDef = await reopenCustomDefinition(saved, 'battlearmor');
      const reopened = createBattleArmorStore(
        mapBattleArmorDefinitionToState(reopenedDef),
      ).getState();
      expect(reopened.hasTurretMount).toBe(false);
      expect(reopened.turretSize).toBe(0);

      // Re-save and re-reopen to ensure removal stays sticky
      const savedAgain = serializeCustomSmallUnitState(
        reopened,
        baIdentity(reopened, 'custom-fenrir-noturret-2'),
      );
      expect(savedAgain.turretSize).toBeUndefined();
      const reopenedAgain = createBattleArmorStore(
        mapBattleArmorDefinitionToState(
          await reopenCustomDefinition(savedAgain, 'battlearmor'),
        ),
      ).getState();

      const exported = exportBlkOrThrow(reopenedAgain);
      expect(exported).not.toContain('<turret>');
      const reparsedMass = deriveBattleArmorSourceMass(
        parseBlkOrThrow(exported),
      );
      expect(reparsedMass.troopers[0].getWeightMisc).toBe(0);
      expect(tonnageDifference(reparsedMass.weightTotal!, 8)).toBe(-0.32);

      // Switching chassis Quad -> Biped also clears turret state through reopen/export
      const bipedStore = createBattleArmorStore(
        mapBattleArmorDefinitionToState(importedDef),
      );
      bipedStore.getState().setChassisType(BattleArmorChassisType.BIPED);
      const bipedSaved = serializeCustomSmallUnitState(
        bipedStore.getState(),
        baIdentity(bipedStore.getState(), 'custom-fenrir-biped'),
      );
      expect(bipedSaved.turretSize).toBeUndefined();
      const bipedReopened = createBattleArmorStore(
        mapBattleArmorDefinitionToState(
          await reopenCustomDefinition(bipedSaved, 'battlearmor'),
        ),
      ).getState();
      expect(bipedReopened.hasTurretMount).toBe(false);
      expect(exportBlkOrThrow(bipedReopened)).not.toContain('<turret>');
    });

    it('rejects malformed or negative <turret> tags and refuses Quad turret export without explicit capacity', async () => {
      const badTurretBlk = fenrir.blk.replace('Modular:3', 'Modular:abc');
      const badImport = await importBLKDefinition(badTurretBlk);
      expect(badImport.success).toBe(false);

      const negTurretBlk = fenrir.blk.replace('Modular:3', 'Modular:-1');
      const negImport = await importBLKDefinition(negTurretBlk);
      expect(negImport.success).toBe(false);

      // Quad BA with turret flag enabled but no turretSize must be refused (no invented default)
      const noTurretBlk = fenrir.blk.replace(
        /<turret>[\s\S]*?<\/turret>\s*/i,
        '',
      );
      const noTurretDef = await importBlkOrThrow(noTurretBlk, 'battlearmor');
      const store = createBattleArmorStore(
        mapBattleArmorDefinitionToState(noTurretDef),
      );
      store.getState().setTurretMount(true);
      const exportResult = blkExporter.export(store.getState());
      expect(exportResult.success).toBe(false);
      expect(exportResult.errors.join(' ')).toMatch(/turret/i);
    });
  });

  describe('Infantry Beast Mount (Beast Infantry Hipposaur)', () => {
    const hipposaur = getPinnedInfantryFixture(
      'Beast Infantry (Hipposaur)(Auto-Rifle_Auto-Cannon).blk',
    );

    it('preserves Beast:Hipposaur through native handler -> export and respects native Foot edit', async () => {
      const handler = createInfantryHandler();
      const sourceDoc = parseBlkOrThrow(hipposaur.blk);
      const parsed = handler.parse(sourceDoc);
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));

      expect(parsed.data.unit.motionType).toBe(SquadMotionType.BEAST);
      expect(parsed.data.unit.beastMount).toBe('Beast:Hipposaur');
      expect(parsed.data.unit.movement).toEqual({
        groundMP: 1,
        jumpMP: 0,
        umuMP: 2,
      });

      const exportedNative = exportBlkOrThrow(parsed.data.unit);
      expect(exportedNative).toContain(
        '<motion_type>\nBeast:Hipposaur\n</motion_type>',
      );
      expect(exportedNative).not.toContain('<armordivisor>');

      // Editing native Beast IInfantry to Foot must emit Leg, not stale Beast:Hipposaur
      const editedNative = {
        ...parsed.data.unit,
        motionType: SquadMotionType.FOOT,
        beastMount: undefined,
      };
      const editedBlk = exportBlkOrThrow(editedNative);
      expect(editedBlk).toContain('<motion_type>\nLeg\n</motion_type>');
      expect(editedBlk).not.toContain('Beast:Hipposaur');

      const importedDef = await importBlkOrThrow(hipposaur.blk, 'infantry');
      expect(importedDef.motionType).toBe('BEAST');
      expect(importedDef.beastMount).toBe('Beast:Hipposaur');
      expect(importedDef.motiveType).toBe('Beast:Hipposaur');
    });

    it('keeps Beast:Hipposaur when an unrelated live edit (setSquadSize) modifies the platoon', async () => {
      const importedDef = await importBlkOrThrow(hipposaur.blk, 'infantry');
      const mapped = mapInfantryDefinition(importedDef);
      const store = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      });

      store.getState().setSquadSize(3);
      const edited = store.getState();
      expect(edited.isModified).toBe(true);
      expect(edited.motionType).toBe(SquadMotionType.BEAST);
      expect(edited.beastMount).toBe('Beast:Hipposaur');

      const exported = exportBlkOrThrow(edited);
      expect(exported).toContain(
        '<motion_type>\nBeast:Hipposaur\n</motion_type>',
      );
      const mass = computeInfantrySourceConstruction(parseBlkOrThrow(exported));
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      // TestInfantry.java:584-596: (35.5 + 0.2 * 3) * 4 = 144.4t exact, 144.5t design
      expect(mass.weightExact).toBeCloseTo(144.4, 9);
      expect(mass.weightDesign).toBe(144.5);
    });

    it('propagates a changed beast mount (Beast:Hipposaur -> Beast:Elephant) through save/reopen, BV, and BLK export/reparse', async () => {
      const importedDef = await importBlkOrThrow(hipposaur.blk, 'infantry');
      const mapped = mapInfantryDefinition(importedDef);
      const store = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      });
      const hipposaurBV = store.getState().bvBreakdown!.final;

      // Switch Hipposaur (35.5t, divisor 4.0, SUBMARINE/SCUBA) -> Elephant (6.0t, divisor 2.0, INF_LEG)
      store.getState().setBeastMount('Beast:Elephant');
      const edited = store.getState();
      expect(edited.motionType).toBe(SquadMotionType.BEAST);
      expect(edited.beastMount).toBe('Beast:Elephant');
      expect(edited.groundMP).toBe(2);
      expect(edited.jumpMP).toBe(0);
      expect(edited.umuMP).toBe(0);
      // Environment Suit, Hostile (2.0) * Elephant (2.0) = 4.0
      expect(edited.damageDivisor).toBe(4);
      expect(edited.bvBreakdown!.final).toBeLessThan(hipposaurBV);
      const expectedBV = edited.bvBreakdown!.final;

      const saved = serializeCustomSmallUnitState(
        edited,
        infIdentity(edited, 'custom-inf-elephant'),
      );
      expect(saved.motionType).toBe('BEAST');
      expect(saved.motiveType).toBe('Beast:Elephant');
      expect(saved.beastMount).toBe('Beast:Elephant');
      expect(calculateUnitBV(saved)).toBe(expectedBV);

      const reopenedDef = await reopenCustomDefinition(saved, 'infantry');
      const reopenedMapped = mapInfantryDefinition(reopenedDef);
      const reopened = createInfantryStore({
        ...createDefaultInfantryState(reopenedMapped),
        ...reopenedMapped,
      }).getState();
      expect(reopened.beastMount).toBe('Beast:Elephant');
      expect(reopened.damageDivisor).toBe(4);
      expect(reopened.librarySource).toEqual(importedDef);
      expect(reopened.bvBreakdown?.final).toBe(expectedBV);

      const exported = exportBlkOrThrow(reopened);
      expect(exported).toContain(
        '<motion_type>\nBeast:Elephant\n</motion_type>',
      );
      expect(exported).not.toContain('Beast:Hipposaur');
      expect(exported).not.toContain(
        '<specialization>\n4096\n</specialization>',
      );
      expect(exported).not.toContain('<armordivisor>');

      const reparsedDoc = parseBlkOrThrow(exported);
      const reparsedMass = computeInfantrySourceConstruction(reparsedDoc);
      const reparsedUnit =
        createInfantryHandler().parse(reparsedDoc).data!.unit;
      const reparsedBV = calculateInfantryBVFromUnit(reparsedUnit);
      expect(reparsedMass.available).toBe(true);
      if (!reparsedMass.available) return;
      // InfantryMount.java:293 (Elephant VERY_LARGE: 2 troops/creature, 6.0t)
      // TestInfantry.java:584-596: (6.0 + 0.2 * 2) * 4 = 25.6t exact, 26.0t design
      expect(reparsedMass.terms['mount.weight']).toBeCloseTo(24, 9);
      expect(reparsedMass.terms['mount.trooperGear']).toBeCloseTo(1.6, 9);
      expect(reparsedMass.weightExact).toBeCloseTo(25.6, 9);
      expect(reparsedMass.weightDesign).toBe(26);
      expect(reparsedUnit.damageDivisor).toBe(4);
      expect(reparsedBV.final).toBe(expectedBV);
    });

    it('preserves beast mount removal (setInfantryMotive & setBeastMount(undefined)) across repeated save/reopen and BLK export', async () => {
      const importedDef = await importBlkOrThrow(hipposaur.blk, 'infantry');
      const mapped = mapInfantryDefinition(importedDef);
      const store = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      });

      store.getState().setInfantryMotive(InfantryMotive.MOTORIZED);
      const edited = store.getState();
      expect(edited.motionType).toBe(SquadMotionType.MOTORIZED);
      expect(edited.infantryMotive).toBe(InfantryMotive.MOTORIZED);
      expect(edited.beastMount).toBeUndefined();
      // Environment Suit, Hostile (2.0) without Hipposaur (4.0)
      expect(edited.damageDivisor).toBe(2);
      const expectedBV = edited.bvBreakdown!.final;

      const saved = serializeCustomSmallUnitState(
        edited,
        infIdentity(edited, 'custom-inf-motorized'),
      );
      expect(saved.motionType).toBe('MOTORIZED');
      expect(saved.motiveType).toBe('Motorized');
      expect(saved.beastMount).toBeUndefined();
      expect(calculateUnitBV(saved)).toBe(expectedBV);

      const reopenedDef = await reopenCustomDefinition(saved, 'infantry');
      const reopenedMapped = mapInfantryDefinition(reopenedDef);
      const reopened = createInfantryStore({
        ...createDefaultInfantryState(reopenedMapped),
        ...reopenedMapped,
      }).getState();
      expect(reopened.motionType).toBe(SquadMotionType.MOTORIZED);
      expect(reopened.beastMount).toBeUndefined();
      expect(reopened.damageDivisor).toBe(2);
      expect(reopened.librarySource).toEqual(importedDef);

      // Re-save and re-reopen to verify beast mount stays absent
      const savedAgain = serializeCustomSmallUnitState(
        reopened,
        infIdentity(reopened, 'custom-inf-motorized-2'),
      );
      expect(savedAgain.beastMount).toBeUndefined();
      const reopenedAgainMapped = mapInfantryDefinition(
        await reopenCustomDefinition(savedAgain, 'infantry'),
      );
      const reopenedAgain = createInfantryStore({
        ...createDefaultInfantryState(reopenedAgainMapped),
        ...reopenedAgainMapped,
      }).getState();

      const exported = exportBlkOrThrow(reopenedAgain);
      expect(exported).toContain('<motion_type>\nMotorized\n</motion_type>');
      expect(exported).not.toContain('Beast:Hipposaur');
      expect(exported).not.toContain(
        '<specialization>\n4096\n</specialization>',
      );
      expect(exported).not.toContain('<armordivisor>');

      const reparsedDoc = parseBlkOrThrow(exported);
      const reparsedMass = computeInfantrySourceConstruction(reparsedDoc);
      const reparsedUnit =
        createInfantryHandler().parse(reparsedDoc).data!.unit;
      expect(reparsedMass.available).toBe(true);
      if (!reparsedMass.available) return;
      expect(reparsedMass.terms['mount.weight']).toBeUndefined();
      // 4 squads * 7 troopers * 0.195t (Motorized) = 5.46t
      expect(reparsedMass.terms['trooper.base']).toBeCloseTo(5.46, 9);
      expect(reparsedUnit.damageDivisor).toBe(2);
      expect(calculateInfantryBVFromUnit(reparsedUnit).final).toBe(expectedBV);

      // Direct removal via setBeastMount(undefined) switches cleanly to Foot
      const footStore = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      });
      footStore.getState().setBeastMount(undefined);
      expect(footStore.getState().motionType).toBe(SquadMotionType.FOOT);
      expect(footStore.getState().beastMount).toBeUndefined();
      expect(footStore.getState().damageDivisor).toBe(2);
      expect(exportBlkOrThrow(footStore.getState())).toContain(
        '<motion_type>\nLeg\n</motion_type>',
      );
    });

    it('does not double-count beast mount divisor on an unarmored Beast:Elephant round-trip', async () => {
      const unarmoredElephantBlk = `<BlockVersion>\n1\n</BlockVersion>
<Version>\nMAM0\n</Version>
<UnitType>\nInfantry\n</UnitType>
<Name>\nBeast Infantry\n</Name>
<Model>\n(Elephant Unarmored)\n</Model>
<year>\n3050\n</year>
<type>\nIS Level 3\n</type>
<motion_type>\nBeast:Elephant\n</motion_type>
<squad_size>\n2\n</squad_size>
<squadn>\n4\n</squadn>
<Primary>\nInfantryAssaultRifle\n</Primary>`;

      const importedDef = await importBlkOrThrow(
        unarmoredElephantBlk,
        'infantry',
      );
      const mapped = mapInfantryDefinition(importedDef);
      const state = createInfantryStore({
        ...createDefaultInfantryState(mapped),
        ...mapped,
      }).getState();
      expect(state.damageDivisor).toBe(2);

      const exported = exportBlkOrThrow(state);
      expect(exported).not.toContain('<armordivisor>');
      const reparsed = createInfantryHandler().parse(parseBlkOrThrow(exported));
      if (!reparsed.success) throw new Error(reparsed.error.errors.join('; '));
      expect(reparsed.data.unit.damageDivisor).toBe(2);
    });

    it('rejects invalid Beast:* mount specs and refuses BEAST export without a beastMount', async () => {
      const invalidBeastBlk = hipposaur.blk.replace(
        'Beast:Hipposaur',
        'Beast:NonexistentMount',
      );
      const badImport = await importBLKDefinition(invalidBeastBlk);
      expect(badImport.success).toBe(false);

      const store = createInfantryStore(createDefaultInfantryState());
      expect(() =>
        store.getState().setBeastMount('Beast:NonexistentMount'),
      ).toThrow(/Invalid infantry beast mount/);

      store.getState().setMotionType(SquadMotionType.BEAST);
      expect(store.getState().beastMount).toBeUndefined();
      const exportResult = blkExporter.export(store.getState());
      expect(exportResult.success).toBe(false);
      expect(exportResult.errors.join(' ')).toMatch(/Beast:<spec>/i);
    });
  });
});
