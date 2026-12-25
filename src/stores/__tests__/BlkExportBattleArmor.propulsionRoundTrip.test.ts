/**
 * Battle Armor BLK Propulsion Export & Reload Round-Trip Tests
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:1043-1059,1145-1166` (`jumpingMP` for all BA secondary MP,
 *   `slotless_equipment` at `LOC_NONE`, no `<umump>` tag)
 * - `BLKBattleArmorFile.java:104-120,171-190` (`motion_type`, `cruiseMP`,
 *   `jumpingMP`, slotless motive equipment deduplication)
 * - `BattleArmor.java:441-443,537-545` (`INF_UMU` does not grant jump MP from
 *   `originalJumpMP`; `F_MECHANICAL_JUMP_BOOSTER` adds +1 jump MP when 0)
 * - `TestBattleArmor.java:187-190,487-501,648-652` (secondary motive mass rates,
 *   single Mechanical Jump Booster cap)
 */

import fs from 'node:fs';
import path from 'node:path';

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createUMUBADocument } from '@/services/units/handlers/__tests__/BattleArmorUnitHandler.test-helpers';
import { createBattleArmorHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultBattleArmorState,
  type BattleArmorState,
} from '@/unit-editor/battleArmorState';
import {
  isBattleArmorMotiveMount,
  isMechanicalJumpBoosterMount,
  syncBattleArmorMechanicalJumpBoosters,
  syncBattleArmorUmuMP,
} from '@/utils/construction/battlearmor/propulsionSync';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';

const BA_DIR = 'public/data/units/battlearmor';
const blkExporter = getBlkExportService();
const blkParser = new BlkParserService();
const baHandler = createBattleArmorHandler();

function readCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}

function loadCatalogStore(filename: string) {
  return createBattleArmorStore(
    mapBattleArmorDefinitionToState(readCatalogBA(filename)),
  );
}

function exportBlkOrThrow(state: BattleArmorState): string {
  const result = blkExporter.export(state);
  if (!result.success || !result.content) {
    throw new Error(`BLK export failed: ${result.errors.join('; ')}`);
  }
  return result.content;
}

async function reloadViaBlk(blk: string) {
  const parsed = blkParser.parse(blk);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  const handlerResult = baHandler.parse(parsed.data.document);
  if (!handlerResult.success) {
    throw new Error(
      `BA handler parse failed: ${handlerResult.error.errors.join('; ')}`,
    );
  }
  const imported = await importBLKDefinition(blk);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${JSON.stringify(imported.error)}`,
    );
  }
  const reopenedState = mapBattleArmorDefinitionToState(
    imported.data.definition,
  );
  const reopenedStore = createBattleArmorStore(reopenedState);
  return {
    document: parsed.data.document,
    handlerUnit: handlerResult.data.unit,
    handlerBV: baHandler.calculateBV(handlerResult.data.unit),
    definition: imported.data.definition,
    reopenedState,
    reopenedStore,
  };
}

describe('Battle Armor BLK propulsion export & reload round-trip', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('exports real Achileus edited to UMU 2 via MegaMek-compatible <jumpingMP> and reloads cleanly without equipment duplication', async () => {
    const store = loadCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    store.getState().setMotionType(SquadMotionType.UMU);
    store.getState().setUmuMP(2);

    const edited = store.getState();
    expect(edited.motionType).toBe(SquadMotionType.UMU);
    expect(edited.jumpMP).toBe(0);
    expect(edited.umuMP).toBe(2);
    expect(edited.weightPerTrooper).toBe(720);
    const liveBV = edited.bvBreakdown!.final;

    // BLK export must match MegaMek BLKFile.java:1162 & BLKBattleArmorFile.java:118-120
    const blk = exportBlkOrThrow(edited);
    expect(blk).toContain('<motion_type>\nUMU\n</motion_type>');
    expect(blk).toContain('<cruiseMP>\n1\n</cruiseMP>');
    expect(blk).toContain('<jumpingMP>\n2\n</jumpingMP>');
    expect(blk).not.toContain('<umump>');
    expect(blk).toContain('<slotless_equipment>\nBAUMU\n</slotless_equipment>');
    expect(blk).not.toContain('BAJumpJet');

    // Full reload through BlkParserService -> BattleArmorUnitHandler -> importBLKDefinition -> store
    const first = await reloadViaBlk(blk);
    expect(first.document.motionType).toBe('UMU');
    expect(first.document.jumpingMP).toBe(2);
    expect(first.document.rawTags['umump']).toBeUndefined();

    expect(first.handlerUnit.motionType).toBe(SquadMotionType.UMU);
    expect(first.handlerUnit.movement).toEqual({
      groundMP: 1,
      jumpMP: 0,
      umuMP: 2,
    });
    expect(first.handlerUnit.jumpMP).toBe(0);
    expect(first.handlerUnit.umuMP).toBe(2);
    expect(first.handlerUnit.weightPerTrooper).toBe(720);
    expect(first.handlerBV).toBe(liveBV);
    expect(
      first.handlerUnit.equipment.filter(isBattleArmorMotiveMount),
    ).toHaveLength(1);
    expect(
      first.handlerUnit.equipment.filter((m) => m.name === 'BAUMU'),
    ).toHaveLength(1);

    expect(first.reopenedState.motionType).toBe(SquadMotionType.UMU);
    expect(first.reopenedState.groundMP).toBe(1);
    expect(first.reopenedState.jumpMP).toBe(0);
    expect(first.reopenedState.umuMP).toBe(2);
    expect(first.reopenedState.weightPerTrooper).toBe(720);
    expect(
      deriveBattleArmorSuitMassFromState(first.reopenedState).perSuitMassKg,
    ).toBe(720);
    expect(first.reopenedState.equipment).toHaveLength(12);
    expect(
      first.reopenedState.equipment.filter(isBattleArmorMotiveMount),
    ).toHaveLength(1);
    expect(
      first.reopenedState.equipment.filter((m) => m.name === 'BAUMU'),
    ).toHaveLength(1);
    expect(first.reopenedStore.getState().bvBreakdown?.final).toBe(liveBV);

    // Second export -> reload cycle must remain idempotent with zero duplication
    const secondBlk = exportBlkOrThrow(first.reopenedStore.getState());
    expect(secondBlk).toContain('<jumpingMP>\n2\n</jumpingMP>');
    expect(secondBlk).not.toContain('<umump>');
    expect(secondBlk).toContain(
      '<slotless_equipment>\nBAUMU\n</slotless_equipment>',
    );
    const second = await reloadViaBlk(secondBlk);
    expect(second.reopenedState.motionType).toBe(SquadMotionType.UMU);
    expect(second.reopenedState.jumpMP).toBe(0);
    expect(second.reopenedState.umuMP).toBe(2);
    expect(second.reopenedState.weightPerTrooper).toBe(720);
    expect(second.reopenedState.equipment).toHaveLength(12);
    expect(second.reopenedStore.getState().bvBreakdown?.final).toBe(liveBV);
  });

  it('round-trips Achileus across JUMP, VTOL, FOOT, and UMU 0 with exact mass, BV, and motive equipment', async () => {
    // 1. JUMP 3 (unedited Achileus -> 705 kg)
    const jumpStore = loadCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    const jumpBlk = exportBlkOrThrow(jumpStore.getState());
    expect(jumpBlk).toContain('<motion_type>\nJump\n</motion_type>');
    expect(jumpBlk).toContain('<jumpingMP>\n3\n</jumpingMP>');
    expect(jumpBlk).toContain(
      '<slotless_equipment>\nBAJumpJet\n</slotless_equipment>',
    );
    const jumpReload = await reloadViaBlk(jumpBlk);
    expect(jumpReload.reopenedState.motionType).toBe(SquadMotionType.JUMP);
    expect(jumpReload.reopenedState.jumpMP).toBe(3);
    expect(jumpReload.reopenedState.umuMP).toBe(0);
    expect(jumpReload.reopenedState.weightPerTrooper).toBe(705);
    expect(
      jumpReload.reopenedState.equipment.filter((m) => m.name === 'BAJumpJet'),
    ).toHaveLength(1);
    expect(jumpReload.reopenedStore.getState().bvBreakdown?.final).toBe(
      jumpStore.getState().bvBreakdown?.final,
    );

    // 2. VTOL 2 (630 + 2*40 = 710 kg)
    const vtolStore = loadCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    vtolStore.getState().setMotionType(SquadMotionType.VTOL);
    vtolStore.getState().setJumpMP(2);
    const vtolBlk = exportBlkOrThrow(vtolStore.getState());
    expect(vtolBlk).toContain('<motion_type>\nVTOL\n</motion_type>');
    expect(vtolBlk).toContain('<jumpingMP>\n2\n</jumpingMP>');
    expect(vtolBlk).not.toContain('<umump>');
    expect(vtolBlk).toContain(
      '<slotless_equipment>\nBAVTOL\n</slotless_equipment>',
    );
    expect(vtolBlk).not.toContain('BAJumpJet');
    const vtolReload = await reloadViaBlk(vtolBlk);
    expect(vtolReload.handlerUnit.motionType).toBe(SquadMotionType.VTOL);
    expect(vtolReload.handlerUnit.jumpMP).toBe(2);
    expect(vtolReload.handlerUnit.umuMP).toBe(0);
    expect(vtolReload.reopenedState.motionType).toBe(SquadMotionType.VTOL);
    expect(vtolReload.reopenedState.jumpMP).toBe(2);
    expect(vtolReload.reopenedState.umuMP).toBe(0);
    expect(vtolReload.reopenedState.weightPerTrooper).toBe(710);
    expect(
      vtolReload.reopenedState.equipment.filter(isBattleArmorMotiveMount),
    ).toHaveLength(1);
    expect(
      vtolReload.reopenedState.equipment.filter((m) => m.name === 'BAVTOL'),
    ).toHaveLength(1);
    expect(vtolReload.reopenedStore.getState().bvBreakdown?.final).toBe(
      vtolStore.getState().bvBreakdown?.final,
    );

    // 3. FOOT (630 kg, no jumpingMP, no slotless motive equipment)
    const footStore = loadCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    footStore.getState().setMotionType(SquadMotionType.FOOT);
    const footBlk = exportBlkOrThrow(footStore.getState());
    expect(footBlk).toContain('<motion_type>\nLeg\n</motion_type>');
    expect(footBlk).not.toContain('<jumpingMP>');
    expect(footBlk).not.toContain('<umump>');
    expect(footBlk).not.toContain('<slotless_equipment>');
    const footReload = await reloadViaBlk(footBlk);
    expect(footReload.reopenedState.motionType).toBe(SquadMotionType.FOOT);
    expect(footReload.reopenedState.jumpMP).toBe(0);
    expect(footReload.reopenedState.umuMP).toBe(0);
    expect(footReload.reopenedState.weightPerTrooper).toBe(630);
    expect(
      footReload.reopenedState.equipment.filter(isBattleArmorMotiveMount),
    ).toHaveLength(0);
    expect(footReload.reopenedStore.getState().bvBreakdown?.final).toBe(
      footStore.getState().bvBreakdown?.final,
    );

    // 4. UMU 0 (630 kg, no jumpingMP, no BAUMU)
    const umuZeroStore = loadCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    umuZeroStore.getState().setMotionType(SquadMotionType.UMU);
    umuZeroStore.getState().setUmuMP(0);
    const umuZeroBlk = exportBlkOrThrow(umuZeroStore.getState());
    expect(umuZeroBlk).toContain('<motion_type>\nUMU\n</motion_type>');
    expect(umuZeroBlk).not.toContain('<jumpingMP>');
    expect(umuZeroBlk).not.toContain('<umump>');
    expect(umuZeroBlk).not.toContain('<slotless_equipment>');
    const umuZeroReload = await reloadViaBlk(umuZeroBlk);
    expect(umuZeroReload.reopenedState.motionType).toBe(SquadMotionType.UMU);
    expect(umuZeroReload.reopenedState.jumpMP).toBe(0);
    expect(umuZeroReload.reopenedState.umuMP).toBe(0);
    expect(umuZeroReload.reopenedState.weightPerTrooper).toBe(630);
    expect(umuZeroReload.reopenedStore.getState().bvBreakdown?.final).toBe(
      umuZeroStore.getState().bvBreakdown?.final,
    );
  });

  it('deduplicates Mechanical Jump Boosters and slotless motive equipment across export, handler reload, and propulsion sync', async () => {
    // 1. Store-edited Achileus UMU 2 + Mechanical Jump Boosters (+50 kg -> 770 kg)
    const mjbStore = loadCatalogStore(
      'Achileus Light Battle Armor (WoB)(Sqd4).json',
    );
    mjbStore.getState().setMotionType(SquadMotionType.UMU);
    mjbStore.getState().setUmuMP(2);
    mjbStore.getState().setMechanicalJumpBoosters(true);
    expect(mjbStore.getState().weightPerTrooper).toBe(770);
    const mjbLiveBV = mjbStore.getState().bvBreakdown!.final;

    const mjbBlk = exportBlkOrThrow(mjbStore.getState());
    expect(mjbBlk.match(/BAMechanicalJumpBooster/g)).toHaveLength(1);
    expect(mjbBlk).toContain('BAMechanicalJumpBooster:Body');
    expect(mjbBlk).toContain('<jumpingMP>\n2\n</jumpingMP>');
    expect(mjbBlk).toContain(
      '<slotless_equipment>\nBAUMU\n</slotless_equipment>',
    );

    const mjbReload = await reloadViaBlk(mjbBlk);
    expect(mjbReload.handlerUnit.hasMechanicalJumpBoosters).toBe(true);
    expect(mjbReload.handlerUnit.weightPerTrooper).toBe(770);
    expect(
      mjbReload.handlerUnit.equipment.filter(isMechanicalJumpBoosterMount),
    ).toHaveLength(1);
    expect(mjbReload.reopenedState.weightPerTrooper).toBe(770);
    expect(
      mjbReload.reopenedState.equipment.filter(isMechanicalJumpBoosterMount),
    ).toHaveLength(1);
    expect(mjbReload.reopenedStore.getState().bvBreakdown?.final).toBe(
      mjbLiveBV,
    );

    // 2. Raw state with hasMechanicalJumpBoosters=true and no MJB mount synthesizes exactly 1 MJB on export
    const rawMjbState: BattleArmorState = {
      ...createDefaultBattleArmorState({
        weightClass: BattleArmorWeightClass.MEDIUM,
      }),
      hasMechanicalJumpBoosters: true,
    };
    const rawMjbBlk = exportBlkOrThrow(rawMjbState);
    expect(rawMjbBlk.match(/BAMechanicalJumpBooster/g)).toHaveLength(1);
    expect(rawMjbBlk).toContain('BAMechanicalJumpBooster:Body');

    // 3. Raw state with duplicate slotless BAUMU mounts exports a single BAUMU line
    const dupSlotlessState: BattleArmorState = {
      ...mjbStore.getState(),
      equipment: [
        ...mjbStore.getState().equipment,
        {
          id: 'dup-baumu',
          sourceRow: null,
          equipmentId: 'BAUMU',
          name: 'BAUMU',
          location: BattleArmorLocation.SQUAD,
          unitLocation: 'NONE',
          isAPMount: false,
          isTurretMounted: false,
          isModular: false,
        },
      ],
    };
    const dedupExportBlk = exportBlkOrThrow(dupSlotlessState);
    expect(dedupExportBlk.match(/\bBAUMU\b/g)).toHaveLength(1);

    // 4. Raw BLK with duplicate <slotless_equipment> BAUMU lines deduplicates on handler parse
    //    while preserving non-motive slotless items
    const dupBlk = mjbBlk.replace(
      '<slotless_equipment>\nBAUMU\n</slotless_equipment>',
      '<slotless_equipment>\nBAUMU\nBAUMU\n</slotless_equipment>',
    );
    const dupReload = await reloadViaBlk(dupBlk);
    expect(
      dupReload.handlerUnit.equipment.filter(isBattleArmorMotiveMount),
    ).toHaveLength(1);
    expect(
      dupReload.reopenedState.equipment.filter(isBattleArmorMotiveMount),
    ).toHaveLength(1);

    // 5. propulsionSync deduplicates duplicate BAUMU & duplicate MJB in raw slices
    const umuSyncPatch = syncBattleArmorUmuMP(
      2,
      dupSlotlessState,
      () => 'sync-id',
    );
    expect(
      umuSyncPatch.equipment?.filter(isBattleArmorMotiveMount),
    ).toHaveLength(1);

    const dupMjbSlice: BattleArmorState = {
      ...mjbStore.getState(),
      equipment: [
        ...mjbStore.getState().equipment,
        {
          id: 'dup-mjb',
          sourceRow: null,
          equipmentId: 'BAMechanicalJumpBooster',
          name: 'BAMechanicalJumpBooster',
          location: BattleArmorLocation.BODY,
          isAPMount: false,
          isTurretMounted: false,
          isModular: false,
        },
      ],
    };
    const mjbSyncPatch = syncBattleArmorMechanicalJumpBoosters(
      true,
      dupMjbSlice,
      () => 'mjb-id',
    );
    expect(
      mjbSyncPatch.equipment?.filter(isMechanicalJumpBoosterMount),
    ).toHaveLength(1);
  });

  it('preserves legacy raw <umump> control, stock Tengu Leg+jumpingMP, and stale raw UMU export control', async () => {
    // 1. Legacy raw <umump> tag control (createUMUBADocument: motionType='umu', jumpingMP=2, rawTags.umump='4')
    const legacyDoc = createUMUBADocument();
    const legacyParsed = baHandler.parse(legacyDoc);
    expect(legacyParsed.success).toBe(true);
    expect(legacyParsed.data?.unit?.motionType).toBe(SquadMotionType.UMU);
    expect(legacyParsed.data?.unit?.umuMP).toBe(4);
    expect(legacyParsed.data?.unit?.jumpMP).toBe(0);
    expect(legacyParsed.data?.unit?.movement).toEqual({
      groundMP: 1,
      jumpMP: 0,
      umuMP: 4,
    });

    // 2. MegaMek-native UMU document (no <umump> tag, jumpingMP=2) reads umuMP=2, jumpMP=0
    const nativeUmuDoc = createUMUBADocument();
    const nativeUmuParsed = baHandler.parse({
      ...nativeUmuDoc,
      rawTags: {},
    });
    expect(nativeUmuParsed.success).toBe(true);
    expect(nativeUmuParsed.data?.unit?.motionType).toBe(SquadMotionType.UMU);
    expect(nativeUmuParsed.data?.unit?.umuMP).toBe(2);
    expect(nativeUmuParsed.data?.unit?.jumpMP).toBe(0);
    expect(nativeUmuParsed.data?.unit?.movement).toEqual({
      groundMP: 1,
      jumpMP: 0,
      umuMP: 2,
    });

    // 3. Unedited stock Tengu (Leg + jumpingMP=2 -> 1490 kg) survives BLK export & reload unchanged
    const tenguStore = loadCatalogStore(
      'Tengu Heavy Battle Armor [ML](Sqd6).json',
    );
    expect(tenguStore.getState().weightPerTrooper).toBe(1490);
    const tenguBlk = exportBlkOrThrow(tenguStore.getState());
    expect(tenguBlk).toContain('<motion_type>\nLeg\n</motion_type>');
    expect(tenguBlk).toContain('<jumpingMP>\n2\n</jumpingMP>');
    const tenguReload = await reloadViaBlk(tenguBlk);
    expect(tenguReload.reopenedState.motionType).toBe(SquadMotionType.FOOT);
    expect(tenguReload.reopenedState.jumpMP).toBe(2);
    expect(tenguReload.reopenedState.umuMP).toBe(0);
    expect(tenguReload.reopenedState.weightPerTrooper).toBe(1490);

    // 4. Raw stale UMU state (motionType=UMU, jumpMP=3, umuMP=2) exports <jumpingMP> 2, never 3
    const achileusBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
    );
    const rawStaleUmu: BattleArmorState = {
      ...achileusBase,
      motionType: SquadMotionType.UMU,
      jumpMP: 3,
      umuMP: 2,
    };
    const staleBlk = exportBlkOrThrow(rawStaleUmu);
    expect(staleBlk).toContain('<jumpingMP>\n2\n</jumpingMP>');
    expect(staleBlk).not.toContain('<jumpingMP>\n3\n</jumpingMP>');
    expect(staleBlk).not.toContain('<umump>');
  });
});
