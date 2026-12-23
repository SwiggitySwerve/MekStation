/**
 * Infantry Editor BLK Round-Trip Tests (`BlkExportInfantry`).
 *
 * Proves detached (`librarySource: undefined`) and edited (`isModified: true`)
 * `InfantryState` BLK export preserves all represented typed facts through
 * single-owner `resolveEffectiveInfantryFacts`, while preserving native
 * `IInfantry` and fresh-draft guards and failing closed on invalid drafts.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:784-785,852-856,981-1041,1167-1247`
 * - `BLKInfantryFile.java:78-111,181-260,264-339,357-388`
 * - `ConvInfantry.java:102-125,1238-1328,1980-2105,2200-2209,2886-2893`
 * - `ProstheticEnhancementType.java:44-63,211-237`
 */

import fs from 'node:fs';
import path from 'node:path';

import { getBlkExportService } from '@/services/conversion/BlkExportService';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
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
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';

const INFANTRY_DIR = 'public/data/units/infantry';
const blkExporter = getBlkExportService();
const blkParser = new BlkParserService();

function loadCatalogDoc(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
}

function openFromContract(doc: IUnitContract): InfantryState {
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

function detach(state: InfantryState, isModified = true): InfantryState {
  return {
    ...state,
    librarySource: undefined,
    isModified,
  };
}

function exportBlkOrThrow(state: InfantryState): string {
  const result = blkExporter.export(state);
  if (!result.success || !result.content) {
    throw new Error(`BLK export failed: ${result.errors.join('; ')}`);
  }
  return result.content;
}

function parseBlkOrThrow(blk: string) {
  const parsed = blkParser.parse(blk);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function fieldGunLines(
  doc: ReturnType<typeof parseBlkOrThrow>,
): readonly string[] {
  return parseBlkLineList(doc.rawTags['Field Guns Equipment']) ?? [];
}

function trooperLines(
  doc: ReturnType<typeof parseBlkOrThrow>,
): readonly string[] {
  return parseBlkLineList(doc.rawTags['Troopers Equipment']) ?? [];
}

async function importBlkOrThrow(blk: string): Promise<IUnitContract> {
  const imported = await importBLKDefinition(blk);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  return UnitContract.parse(imported.data.definition);
}

describe('BlkExportInfantry — detached & edited editor round-trips', () => {
  describe('mounted installations: retain, reassign, remove, duplicates, and ammo pruning', () => {
    it('retains non-catalog Clan artillery & ammo when detached/edited, and removes them cleanly', async () => {
      const doc = loadCatalogDoc('clan-field-artillery-arrow-iv.json');
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);
      const stockBV = calculateUnitBV(doc);

      // Detached + modified (e.g. model rename) still retains CLArrowIV + CLArrowIVAmmo + kit
      const detached = detach(openFromContract(doc), true);
      const blk = exportBlkOrThrow(detached);
      expect(blk).not.toContain('<armorKit>');
      const parsed = parseBlkOrThrow(blk);
      expect(fieldGunLines(parsed)).toEqual(['CLArrowIV', 'CLArrowIVAmmo']);
      expect(trooperLines(parsed)).toContain('Generic Infantry Kit');
      expect(computeInfantrySourceConstruction(parsed)).toEqual(stockWeight);
      const reimported = await importBlkOrThrow(blk);
      expect(calculateUnitBV(reimported)).toBe(stockBV);

      // Removing CLArrowIV prunes orphaned CLArrowIVAmmo and lifts artillery MP cap
      const store = createInfantryStore(detach(openFromContract(doc), false));
      const arrowMount = store
        .getState()
        .mountedInstallations?.find((m) => m.name === 'CLArrowIV');
      expect(arrowMount).toBeDefined();
      store.getState().removeMountedInstallation(arrowMount!.id);

      const removedWeight = computeInfantryCarryingWeightFromState(
        store.getState(),
      );
      const removedBV = store.getState().bvBreakdown!.final;
      const removedBlk = exportBlkOrThrow(detach(store.getState(), true));
      const removedDoc = parseBlkOrThrow(removedBlk);
      expect(fieldGunLines(removedDoc)).toEqual([]);
      expect(computeInfantrySourceConstruction(removedDoc)).toEqual(
        removedWeight,
      );
      const removedImport = await importBlkOrThrow(removedBlk);
      expect(calculateUnitBV(removedImport)).toBe(removedBV);
    });

    it('retains non-catalog Clan LBX-10 field guns & ammo when detached and modified', async () => {
      const doc = loadCatalogDoc(
        'clan-field-gun-point-tracked-clbx10-advanced.json',
      );
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);
      const stockBV = calculateUnitBV(doc);

      const blk = exportBlkOrThrow(detach(openFromContract(doc), true));
      const parsed = parseBlkOrThrow(blk);
      expect(computeInfantrySourceConstruction(parsed)).toEqual(stockWeight);
      const reimported = await importBlkOrThrow(blk);
      expect(calculateUnitBV(reimported)).toBe(stockBV);
    });

    it('supports retain, single removal, reassignment, editor addition, and full ammo pruning on duplicate AC/2 field guns', async () => {
      const doc = loadCatalogDoc('field-gun-century-mhaf-wheeled-ac2.json');
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);

      // 1. Detached retain: 3x Autocannon/2 + 3x IS Ammo AC/2
      const initial = detach(openFromContract(doc), true);
      const initialDoc = parseBlkOrThrow(exportBlkOrThrow(initial));
      expect(
        fieldGunLines(initialDoc).filter((n) => n === 'Autocannon/2'),
      ).toHaveLength(3);
      expect(
        fieldGunLines(initialDoc).filter((n) => n === 'IS Ammo AC/2'),
      ).toHaveLength(3);
      expect(computeInfantrySourceConstruction(initialDoc)).toEqual(
        stockWeight,
      );

      // 2. Remove one exact assignment + add AC/5 (sourceRow: null)
      const store = createInfantryStore(detach(openFromContract(doc), false));
      const firstId = store.getState().fieldGuns[0].assignmentId!;
      store.getState().removeFieldGunAssignment(firstId);
      const ac5 = findFieldGunById('ac5')!;
      store.getState().addFieldGun(buildFieldGun(ac5, 0));

      const addedState = detach(store.getState(), true);
      const addedDoc = parseBlkOrThrow(exportBlkOrThrow(addedState));
      expect(
        fieldGunLines(addedDoc).filter((n) => n === 'Autocannon/2'),
      ).toHaveLength(2);
      expect(
        fieldGunLines(addedDoc).filter((n) => n === 'Autocannon/5'),
      ).toHaveLength(1);
      expect(
        fieldGunLines(addedDoc).filter((n) => n === 'IS Ammo AC/2'),
      ).toHaveLength(3);
      expect(computeInfantrySourceConstruction(addedDoc)).toEqual(
        computeInfantryCarryingWeightFromState(addedState),
      );

      // 3. Reassign one exact assignment (same assignmentId/sourceRow, new weaponId -> AC/5)
      const baseDetached = detach(openFromContract(doc), true);
      const reassigned: InfantryState = {
        ...baseDetached,
        fieldGuns: baseDetached.fieldGuns.map((gun, idx) =>
          idx === 0
            ? {
                ...buildFieldGun(ac5, 0),
                assignmentId: gun.assignmentId,
                sourceRow: gun.sourceRow,
              }
            : gun,
        ),
      };
      const reassignedDoc = parseBlkOrThrow(exportBlkOrThrow(reassigned));
      expect(
        fieldGunLines(reassignedDoc).filter((n) => n === 'Autocannon/2'),
      ).toHaveLength(2);
      expect(
        fieldGunLines(reassignedDoc).filter((n) => n === 'Autocannon/5'),
      ).toHaveLength(1);
      expect(computeInfantrySourceConstruction(reassignedDoc)).toEqual(
        computeInfantryCarryingWeightFromState(reassigned),
      );

      // 4. Remove all 3 AC/2 -> prunes all 3 orphaned IS Ammo AC/2 bins
      const cleared: InfantryState = { ...baseDetached, fieldGuns: [] };
      const clearedDoc = parseBlkOrThrow(exportBlkOrThrow(cleared));
      expect(fieldGunLines(clearedDoc)).toEqual([]);
      expect(computeInfantrySourceConstruction(clearedDoc)).toEqual(
        computeInfantryCarryingWeightFromState(cleared),
      );
    });

    it('preserves exact surviving duplicate spelling by assignmentId and duplicate trooper gear when detached', () => {
      // Duplicate field gun spelling: keep row 1 (ISAC5), drop row 0 (Autocannon/5)
      const ac5 = findFieldGunById('ac5')!;
      const baseDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const dupSpellingState: InfantryState = {
        ...detach(openFromContract(baseDoc), true),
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
        fieldGuns: [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-1',
            sourceRow: 1,
          },
        ],
      };
      const dupDoc = parseBlkOrThrow(exportBlkOrThrow(dupSpellingState));
      expect(fieldGunLines(dupDoc)).toEqual(['ISAC5']);

      // Duplicate trooper Demolition Charges + Mixed Clan chassis header + exact Demo Engineer bit (2)
      const demoDoc = loadCatalogDoc('clan-engineer-point-demolition.json');
      const demoBlk = exportBlkOrThrow(detach(openFromContract(demoDoc), true));
      const demoParsed = parseBlkOrThrow(demoBlk);
      expect(demoParsed.type).toMatch(/^Mixed \(Clan Chassis\)/);
      expect(demoParsed.rawTags['specialization']).toBe('2');
      expect(
        trooperLines(demoParsed).filter((n) => n === 'Demolition Charge'),
      ).toHaveLength(2);

      // Switching Mixed Clan -> pure IS updates <type> cleanly
      const mixedStore = createInfantryStore(
        detach(openFromContract(demoDoc), false),
      );
      mixedStore.getState().setTechBase(TechBase.INNER_SPHERE);
      const pureDoc = parseBlkOrThrow(
        exportBlkOrThrow(detach(mixedStore.getState(), true)),
      );
      expect(pureDoc.type).toMatch(/^IS Level/);
    });
  });

  describe('motion, SCUBA, Submarine, Microlite, Microcopter, and Beast mounts', () => {
    it('preserves Motorized SCUBA, SCUBA+Marine coupling, and Foot switch when detached and modified', () => {
      const doc = loadCatalogDoc(
        'frogmen-blue-water-marine-response-teams-frogmen.json',
      );
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);

      const store = createInfantryStore(detach(openFromContract(doc), false));
      const detachedBlk = exportBlkOrThrow(detach(store.getState(), true));
      const detachedDoc = parseBlkOrThrow(detachedBlk);
      expect(detachedDoc.motionType).toBe('Motorized SCUBA');
      expect(detachedDoc.rawTags['specialization']).toBe('4096');
      expect(computeInfantrySourceConstruction(detachedDoc)).toEqual(
        stockWeight,
      );

      // Adding Marine retains Motorized SCUBA and sets 4096 | 64
      store.getState().setSpecialization(InfantrySpecialization.MARINE);
      const marineDoc = parseBlkOrThrow(
        exportBlkOrThrow(detach(store.getState(), true)),
      );
      expect(marineDoc.motionType).toBe('Motorized SCUBA');
      expect(marineDoc.rawTags['specialization']).toBe(String(4096 | 64));

      // Switching motive to Foot emits Leg and clears SCUBA bit (leaving Marine 64)
      store.getState().setInfantryMotive(InfantryMotive.FOOT);
      const footDoc = parseBlkOrThrow(
        exportBlkOrThrow(detach(store.getState(), true)),
      );
      expect(footDoc.motionType).toBe('Leg');
      expect(footDoc.rawTags['specialization']).toBe('64');
      expect(computeInfantrySourceConstruction(footDoc)).toEqual(
        computeInfantryCarryingWeightFromState(store.getState()),
      );
    });

    it('preserves Submarine, Microlite, and Microcopter declarations when detached and modified', () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');

      const subContract = UnitContract.parse({
        ...baseFoot,
        motionType: 'SUBMARINE',
        motiveType: 'Submarine',
        specializations: 4096,
      });
      const subBlk = exportBlkOrThrow(
        detach(openFromContract(subContract), true),
      );
      const subDoc = parseBlkOrThrow(subBlk);
      expect(subDoc.motionType).toBe('Submarine');
      expect(subDoc.rawTags['specialization']).toBe('4096');
      expect(computeInfantrySourceConstruction(subDoc)).toEqual(
        computeInfantryCarryingWeightFromContract(subContract),
      );

      const microContract = UnitContract.parse({
        ...baseFoot,
        motionType: 'VTOL',
        motiveType: 'Microlite',
        platoon: { squadSize: 5, squadCount: 2, totalTroopers: 10 },
      });
      const microBlk = exportBlkOrThrow(
        detach(openFromContract(microContract), true),
      );
      const microDoc = parseBlkOrThrow(microBlk);
      expect(microDoc.motionType).toBe('Microlite');
      expect(computeInfantrySourceConstruction(microDoc)).toEqual(
        computeInfantryCarryingWeightFromContract(microContract),
      );

      const copterContract = loadCatalogDoc(
        'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
      );
      const copterStore = createInfantryStore(
        detach(openFromContract(copterContract), false),
      );
      const copterDoc = parseBlkOrThrow(
        exportBlkOrThrow(detach(copterStore.getState(), true)),
      );
      expect(copterDoc.motionType).toBe('Microcopter');
      expect(computeInfantrySourceConstruction(copterDoc)).toEqual(
        computeInfantryCarryingWeightFromContract(copterContract),
      );

      copterStore.getState().setInfantryMotive(InfantryMotive.JUMP);
      const jumpedDoc = parseBlkOrThrow(
        exportBlkOrThrow(detach(copterStore.getState(), true)),
      );
      expect(jumpedDoc.motionType).toBe('Jump');
      expect(computeInfantrySourceConstruction(jumpedDoc)).toEqual(
        computeInfantryCarryingWeightFromState(copterStore.getState()),
      );
    });

    it('preserves detached Beast mount, adding Beast:Horse, and removing Beast:Elephant', async () => {
      const aerialDoc = loadCatalogDoc('beast-infantry-aerial.json');
      const aerialBlk = exportBlkOrThrow(
        detach(openFromContract(aerialDoc), true),
      );
      const aerialParsed = parseBlkOrThrow(aerialBlk);
      expect(aerialParsed.motionType).toBe('Beast:Branth');
      expect(trooperLines(aerialParsed)).toContain(
        'Free Worlds League Infantry Kit',
      );
      expect(computeInfantrySourceConstruction(aerialParsed)).toEqual(
        computeInfantryCarryingWeightFromContract(aerialDoc),
      );

      const footStore = createInfantryStore(
        detach(
          openFromContract(
            loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json'),
          ),
          false,
        ),
      );
      footStore.getState().setBeastMount('Beast:Horse');
      const horseBlk = exportBlkOrThrow(detach(footStore.getState(), true));
      const horseParsed = parseBlkOrThrow(horseBlk);
      expect(horseParsed.motionType).toBe('Beast:Horse');
      expect(computeInfantrySourceConstruction(horseParsed)).toEqual(
        computeInfantryCarryingWeightFromState(footStore.getState()),
      );
      const horseImported = await importBlkOrThrow(horseBlk);
      expect(calculateUnitBV(horseImported)).toBe(
        footStore.getState().bvBreakdown!.final,
      );

      const elephantStore = createInfantryStore(
        detach(
          openFromContract(
            loadCatalogDoc('beast-infantry-elephant-auto-rifle-mg.json'),
          ),
          false,
        ),
      );
      elephantStore.getState().setBeastMount(undefined);
      const dismountedBlk = exportBlkOrThrow(
        detach(elephantStore.getState(), true),
      );
      const dismountedParsed = parseBlkOrThrow(dismountedBlk);
      expect(dismountedParsed.motionType).toBe('Leg');
      expect(computeInfantrySourceConstruction(dismountedParsed)).toEqual(
        computeInfantryCarryingWeightFromState(elephantStore.getState()),
      );
    });
  });

  describe('armor kits, custom divisor/name, armor flags, specializations, AntiMekGear, augmentations, prosthetics, and extras', () => {
    it('exports armor kit edits cleanly without legacy UI enum <armorKit> or stale flags', async () => {
      const doc = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const stockBV = calculateUnitBV(doc);

      // Detached stock: Sneak Suit (Camo/IR/ECM) in Troopers Equipment, no bogus <armorKit>
      const store = createInfantryStore(detach(openFromContract(doc), false));
      const stockBlk = exportBlkOrThrow(detach(store.getState(), true));
      expect(stockBlk).not.toContain('<armorKit>');
      const stockParsed = parseBlkOrThrow(stockBlk);
      expect(trooperLines(stockParsed)).toContain('Sneak Suit (Camo/IR/ECM)');
      expect(stockParsed.rawTags['sneakcamo']).toBe('true');
      expect(stockParsed.rawTags['sneakir']).toBe('true');
      expect(stockParsed.rawTags['sneakecm']).toBe('true');
      expect(stockParsed.rawTags['specialization']).toBe('2');
      const stockImport = await importBlkOrThrow(stockBlk);
      expect(calculateUnitBV(stockImport)).toBe(stockBV);

      // Clear armor kit -> strips kit & all sneak flags, keeps Demolition Charge
      store.getState().setArmorKit(InfantryArmorKit.NONE);
      const noneBV = store.getState().bvBreakdown!.final;
      const noneBlk = exportBlkOrThrow(detach(store.getState(), true));
      const noneParsed = parseBlkOrThrow(noneBlk);
      expect(noneParsed.armorKit).toBeUndefined();
      expect(noneParsed.rawTags['sneakcamo']).toBeUndefined();
      expect(noneParsed.rawTags['sneakir']).toBeUndefined();
      expect(noneParsed.rawTags['sneakecm']).toBeUndefined();
      expect(trooperLines(noneParsed)).toEqual(['Demolition Charge']);
      expect(calculateUnitBV(await importBlkOrThrow(noneBlk))).toBe(noneBV);

      // Replace with SNEAK_CAMO -> canonical MegaMek kit name in Troopers Equipment, sneakcamo only
      store.getState().setArmorKit(InfantryArmorKit.SNEAK_CAMO);
      const camoBV = store.getState().bvBreakdown!.final;
      const camoBlk = exportBlkOrThrow(detach(store.getState(), true));
      expect(camoBlk).not.toContain('<armorKit>');
      const camoParsed = parseBlkOrThrow(camoBlk);
      expect(trooperLines(camoParsed)).toContain('Sneak Suit (Camo)');
      expect(camoParsed.rawTags['sneakcamo']).toBe('true');
      expect(camoParsed.rawTags['sneakir']).toBeUndefined();
      expect(camoParsed.rawTags['sneakecm']).toBeUndefined();
      expect(calculateUnitBV(await importBlkOrThrow(camoBlk))).toBe(camoBV);

      // Removing encumbering kit on artillery unit drops encumberingarmor while keeping artillery
      const fwlmDoc = loadCatalogDoc(
        'field-artillery-platoon-fwlm-motorized-thumper-cannon-3079+.json',
      );
      const fwlmStore = createInfantryStore(
        detach(openFromContract(fwlmDoc), false),
      );
      fwlmStore.getState().setArmorKit(InfantryArmorKit.NONE);
      const fwlmBV = fwlmStore.getState().bvBreakdown!.final;
      const fwlmBlk = exportBlkOrThrow(detach(fwlmStore.getState(), true));
      const fwlmParsed = parseBlkOrThrow(fwlmBlk);
      expect(fwlmParsed.rawTags['encumberingarmor']).toBeUndefined();
      expect(fieldGunLines(fwlmParsed)).toEqual([
        'ISThumperCannon',
        'ISThumperCannonAmmo',
      ]);
      expect(calculateUnitBV(await importBlkOrThrow(fwlmBlk))).toBe(fwlmBV);
    });

    it('exports explicit custom armor divisor, custom armor name, and armor flags when detached/edited', async () => {
      const aaDoc = loadCatalogDoc(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const aaStore = createInfantryStore(openFromContract(aaDoc));
      aaStore.getState().setDamageDivisor(3);
      expect(aaStore.getState().bvBreakdown?.final).toBe(139);

      // Works both attached and detached; native InfantryUnitHandler confirms exact BV 139
      const handler = createInfantryHandler();
      for (const candidate of [
        aaStore.getState(),
        detach(aaStore.getState(), true),
      ]) {
        const blk = exportBlkOrThrow(candidate);
        const parsed = parseBlkOrThrow(blk);
        expect(parsed.armorKit).toBeUndefined();
        expect(trooperLines(parsed)).toEqual([]);
        expect(parsed.rawTags['armordivisor']).toBe('3');
        const nativeParsed = handler.parse(parsed);
        expect(nativeParsed.success).toBe(true);
        expect(nativeParsed.data!.unit.damageDivisor).toBe(3);
        expect(handler.calculateBV(nativeParsed.data!.unit)).toBe(139);
        const reimported = await importBlkOrThrow(blk);
        expect(reimported.customArmorDamageDivisor).toBe(3);
        expect(reimported.damageDivisor).toBe(3);
      }

      // Synthetic custom armor name + custom divisor + spacesuit + dest (detached + modified)
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const customArmorContract = UnitContract.parse({
        ...baseFoot,
        armorKit: undefined,
        equipment: [],
        customArmorName: 'Prototype Plate',
        customArmorDamageDivisor: 2.5,
        damageDivisor: 2.5,
        armorFlags: ['spacesuit', 'dest'],
      });
      const customBlk = exportBlkOrThrow(
        detach(openFromContract(customArmorContract), true),
      );
      const customParsed = parseBlkOrThrow(customBlk);
      expect(customParsed.armorKit).toBeUndefined();
      expect(customParsed.rawTags['armor_name']).toBe('Prototype Plate');
      expect(customParsed.rawTags['armordivisor']).toBe('2.5');
      expect(customParsed.rawTags['spacesuit']).toBe('true');
      expect(customParsed.rawTags['dest']).toBe('true');
      const customReimported = await importBlkOrThrow(customBlk);
      expect(customReimported.customArmorName).toBe('Prototype Plate');
      expect(customReimported.customArmorDamageDivisor).toBe(2.5);
      expect(customReimported.armorFlags).toEqual(['spacesuit', 'dest']);
    });

    it('preserves Paramedics (bit 256), specialization clear/change, and AntiMekGear removal/addition', async () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const paramedicsDoc = UnitContract.parse({
        ...baseFoot,
        specializations: 256,
      });
      const paramedicsBlk = exportBlkOrThrow(
        detach(openFromContract(paramedicsDoc), true),
      );
      const paramedicsParsed = parseBlkOrThrow(paramedicsBlk);
      expect(paramedicsParsed.rawTags['specialization']).toBe('256');
      expect(computeInfantrySourceConstruction(paramedicsParsed)).toEqual(
        computeInfantryCarryingWeightFromContract(paramedicsDoc),
      );

      // Specialization clear -> omits <specialization>
      const commandoStore = createInfantryStore(
        detach(
          openFromContract(
            loadCatalogDoc('commando-battlefield-infiltration-units.json'),
          ),
          false,
        ),
      );
      commandoStore.getState().setSpecialization(InfantrySpecialization.NONE);
      const clearedSpecParsed = parseBlkOrThrow(
        exportBlkOrThrow(detach(commandoStore.getState(), true)),
      );
      expect(clearedSpecParsed.rawTags['specialization']).toBeUndefined();

      // AntiMekGear retain and removal on clan-jump-point-mg
      const jumpDoc = loadCatalogDoc('clan-jump-point-mg.json');
      const jumpStore = createInfantryStore(
        detach(openFromContract(jumpDoc), false),
      );
      const withAntiMekBlk = exportBlkOrThrow(
        detach(jumpStore.getState(), true),
      );
      const withAntiMekParsed = parseBlkOrThrow(withAntiMekBlk);
      expect(trooperLines(withAntiMekParsed)).toContain('AntiMekGear');
      expect(withAntiMekParsed.rawTags['antimek']).toBeUndefined();
      expect(computeInfantrySourceConstruction(withAntiMekParsed)).toEqual(
        computeInfantryCarryingWeightFromContract(jumpDoc),
      );

      jumpStore.getState().setAntiMechTraining(false);
      const noAntiMekBlk = exportBlkOrThrow(detach(jumpStore.getState(), true));
      const noAntiMekParsed = parseBlkOrThrow(noAntiMekBlk);
      expect(trooperLines(noAntiMekParsed)).not.toContain('AntiMekGear');
      expect(noAntiMekParsed.rawTags['antimek']).toBeUndefined();
      expect(computeInfantrySourceConstruction(noAntiMekParsed)).toEqual(
        computeInfantryCarryingWeightFromState(jumpStore.getState()),
      );

      // AntiMekGear addition via store action on foot unit
      const footStore = createInfantryStore(
        detach(openFromContract(baseFoot), false),
      );
      footStore.getState().setAntiMechTraining(true);
      const addedAntiMekBlk = exportBlkOrThrow(
        detach(footStore.getState(), true),
      );
      const addedAntiMekParsed = parseBlkOrThrow(addedAntiMekBlk);
      expect(trooperLines(addedAntiMekParsed)).toContain('AntiMekGear');
      expect(addedAntiMekParsed.rawTags['antimek']).toBeUndefined();
      expect(computeInfantrySourceConstruction(addedAntiMekParsed)).toEqual(
        computeInfantryCarryingWeightFromState(footStore.getState()),
      );
      const addedImport = await importBlkOrThrow(addedAntiMekBlk);
      expect(openFromContract(addedImport).hasAntiMechTraining).toBe(true);
    });

    it('preserves augmentations & prosthetics on detached/modified Tau Zombie, extraneousPair1 without Count, and clears on setAugmented(false)', async () => {
      const zombieDoc = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const zombieStore = createInfantryStore(openFromContract(zombieDoc));

      // Detached + isModified: true preserves exact JVM BV (123) and all prosthetic tags
      const zombieBlk = exportBlkOrThrow(detach(zombieStore.getState(), true));
      expect(zombieBlk).not.toContain('<armorKit>');
      const zombieParsed = parseBlkOrThrow(zombieBlk);
      expect(zombieParsed.rawTags['prostheticEnhancement1']).toBe('BALLISTIC');
      expect(zombieParsed.rawTags['prostheticEnhancement1Count']).toBe('2');
      expect(zombieParsed.rawTags['prostheticEnhancement2']).toBe('GRAPPLER');
      expect(zombieParsed.rawTags['prostheticEnhancement2Count']).toBe('2');
      const zombieImport = await importBlkOrThrow(zombieBlk);
      expect(calculateUnitBV(zombieImport)).toBe(123);

      // Real edit (squadSize 6 -> 5) keeps augmentations & prosthetics intact
      zombieStore.getState().setSquadSize(5);
      const resizedBV = zombieStore.getState().bvBreakdown!.final;
      const resizedBlk = exportBlkOrThrow(detach(zombieStore.getState(), true));
      expect(calculateUnitBV(await importBlkOrThrow(resizedBlk))).toBe(
        resizedBV,
      );

      // setAugmented(false) strips augmentations & prosthetics while keeping kit & AntiMekGear
      zombieStore.getState().setAugmented(false);
      const unaugBV = zombieStore.getState().bvBreakdown!.final;
      const unaugBlk = exportBlkOrThrow(detach(zombieStore.getState(), true));
      const unaugParsed = parseBlkOrThrow(unaugBlk);
      expect(unaugParsed.rawTags['augmentation']).toBeUndefined();
      expect(unaugParsed.rawTags['prostheticEnhancement1']).toBeUndefined();
      expect(unaugParsed.rawTags['prostheticEnhancement2']).toBeUndefined();
      expect(trooperLines(unaugParsed)).toContain('Word of Blake Infantry Kit');
      expect(trooperLines(unaugParsed)).toContain('AntiMekGear');
      expect(calculateUnitBV(await importBlkOrThrow(unaugBlk))).toBe(unaugBV);

      // extraneousPair1 emits tag without erroneous extraneousPair1Count (BLKFile.java:1239-1246)
      const withExtraneous: InfantryState = {
        ...detach(openFromContract(zombieDoc), true),
        prostheticEnhancements: {
          prostheticEnhancement1: 'VIBROBLADE',
          extraneousPair1: 'CLIMBING_CLAWS',
        },
        prostheticEnhancementCounts: {
          prostheticEnhancement1: 1,
          extraneousPair1: 2,
        },
      };
      const extBlk = exportBlkOrThrow(withExtraneous);
      const extParsed = parseBlkOrThrow(extBlk);
      expect(extParsed.rawTags['prostheticEnhancement1']).toBe('VIBROBLADE');
      expect(extParsed.rawTags['prostheticEnhancement1Count']).toBe('1');
      expect(extParsed.rawTags['extraneousPair1']).toBe('CLIMBING_CLAWS');
      expect(extParsed.rawTags['extraneousPair1Count']).toBeUndefined();
      expect(calculateUnitBV(await importBlkOrThrow(extBlk))).toBe(
        computeInfantryStateBV(withExtraneous).final,
      );
    });

    it('emits disposableWeapon and srmMunition when present on detached/edited infantry', () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const withExtras = UnitContract.parse({
        ...baseFoot,
        rulesLevel: 'ADVANCED',
        disposableWeapon: 'InfantryDisposableSRM',
        srmMunition: 'Inferno',
      });
      const blk = exportBlkOrThrow(detach(openFromContract(withExtras), true));
      const parsed = parseBlkOrThrow(blk);
      expect(parsed.rawTags['disposableWeapon']).toBe('InfantryDisposableSRM');
      expect(parsed.rawTags['srmMunition']).toBe('Inferno');
    });
  });

  describe('fresh-draft guards and fail-closed negative controls', () => {
    it('does not silently invent source tags on a fresh default draft, and writes canonical kit name when fresh draft selects an armor kit', () => {
      const fresh = createDefaultInfantryState();
      const freshBlk = exportBlkOrThrow(fresh);
      const freshParsed = parseBlkOrThrow(freshBlk);
      expect(freshParsed.motionType).toBe('Leg');
      expect(freshParsed.armorKit).toBeUndefined();
      expect(freshParsed.rawTags['armordivisor']).toBeUndefined();
      expect(freshParsed.rawTags['specialization']).toBeUndefined();
      expect(freshParsed.rawTags['antimek']).toBeUndefined();
      expect(freshParsed.rawTags['augmentation']).toBeUndefined();
      expect(freshParsed.rawTags['disposableWeapon']).toBeUndefined();
      expect(freshParsed.rawTags['srmMunition']).toBeUndefined();
      expect(trooperLines(freshParsed)).toEqual([]);
      expect(fieldGunLines(freshParsed)).toEqual([]);

      // Fresh draft with Flak armor kit writes canonical MegaMek kit name without duplicating Troopers Equipment
      const flakDraft: InfantryState = {
        ...fresh,
        armorKit: InfantryArmorKit.FLAK,
      };
      const flakBlk = exportBlkOrThrow(flakDraft);
      const flakParsed = parseBlkOrThrow(flakBlk);
      expect(flakParsed.armorKit).toBe('Flak, Standard');
      expect(trooperLines(flakParsed)).toEqual([]);

      // Fresh draft with dermal_armor augmentation at default damageDivisor (1) succeeds without bogus armordivisor
      const dermalDraft: InfantryState = {
        ...fresh,
        isAugmented: true,
        augmentationType: 'dermal_armor',
      };
      const dermalParsed = parseBlkOrThrow(exportBlkOrThrow(dermalDraft));
      expect(dermalParsed.rawTags['augmentation']).toBe('dermal_armor');
      expect(dermalParsed.rawTags['armordivisor']).toBeUndefined();

      // Fresh draft with UMU + umuMP 2 exports Motorized SCUBA + SCUBA specialization bit (4096)
      const scubaDraft: InfantryState = {
        ...fresh,
        motionType: SquadMotionType.UMU,
        umuMP: 2,
      };
      const scubaParsed = parseBlkOrThrow(exportBlkOrThrow(scubaDraft));
      expect(scubaParsed.motionType).toBe('Motorized SCUBA');
      expect(scubaParsed.rawTags['specialization']).toBe('4096');
    });

    it('fails closed on duplicate/missing/mismatched assignment identities, invalid beast mount, ambiguous Mechanized, invalid prosthetics, and tag injection', () => {
      const ac5 = findFieldGunById('ac5')!;
      const baseFoot = detach(
        openFromContract(loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json')),
        true,
      );

      // Duplicate assignmentId claimed twice
      const dupClaim = blkExporter.export({
        ...baseFoot,
        mountedInstallations: [
          {
            id: 'inf-mount-0',
            equipmentId: 'autocannon-5',
            name: 'Autocannon/5',
            location: 'FIELD_GUNS',
            sourceRow: 0,
          },
        ],
        fieldGuns: [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-0',
            sourceRow: 0,
          },
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-0',
            sourceRow: 0,
          },
        ],
      });
      expect(dupClaim.success).toBe(false);

      // Missing assignmentId
      const missingClaim = blkExporter.export({
        ...baseFoot,
        mountedInstallations: [],
        fieldGuns: [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-99',
            sourceRow: 99,
          },
        ],
      });
      expect(missingClaim.success).toBe(false);

      // Invalid beast mount
      const badBeast = blkExporter.export({
        ...baseFoot,
        motionType: SquadMotionType.BEAST,
        beastMount: 'Beast:NotARealBeast',
      });
      expect(badBeast.success).toBe(false);

      // Ambiguous Mechanized
      const ambiguousMech = blkExporter.export({
        ...createDefaultInfantryState(),
        motionType: SquadMotionType.MECHANIZED,
        infantryMotive: InfantryMotive.FOOT,
      });
      expect(ambiguousMech.success).toBe(false);

      // Unknown prosthetic slot
      const badSlot = blkExporter.export({
        ...baseFoot,
        isAugmented: true,
        augmentationType: 'pl_ienhanced',
        prostheticEnhancements: { bogusSlot: 'BALLISTIC' },
      });
      expect(badSlot.success).toBe(false);

      // Unknown prosthetic enhancement value
      const badEnhancement = blkExporter.export({
        ...baseFoot,
        isAugmented: true,
        augmentationType: 'pl_ienhanced',
        prostheticEnhancements: { prostheticEnhancement1: 'PlasmaClaw9000' },
      });
      expect(badEnhancement.success).toBe(false);

      // Unknown armor flag
      const badFlag = blkExporter.export({
        ...baseFoot,
        armorFlags: ['not_a_real_armor_flag'],
      });
      expect(badFlag.success).toBe(false);

      // Tag injection in disposableWeapon
      const badLine = blkExporter.export({
        ...baseFoot,
        disposableWeapon: 'Bad\n<UnitType>Tank</UnitType>',
      });
      expect(badLine.success).toBe(false);
    });
  });
});
