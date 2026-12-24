/**
 * Large engines (rating 405-500) in the editor's store.
 *
 * MegaMek 48fcb2f64 Engine.java:255-261 (ratings to 500, large above 400) and
 * :609-645 (a large engine takes two more center torso slots).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { mechTemplateFor } from '@/unit-editor/unitTemplates';
import { calculateEngine } from '@/utils/construction/constructionRules/components';
import { getWalkMPRange } from '@/utils/construction/mechWalkRange';
import { buildStructuralCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/manifest';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

/** A design with a one-slot laser in center torso slot 11 (index 10) and 12. */
function designWithCenterTorsoLasers(tonnage: number, walkMP: number) {
  const store = createUnitStore(
    createDefaultUnitState({
      name: 'Large Engine',
      tonnage,
      walkMP,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  const laser = getEquipmentLookupService()
    .getAllEquipment()
    .find((item) => item.id === 'medium-laser')!;
  for (const slot of [10, 11]) {
    const id = store.getState().addEquipment(laser);
    store
      .getState()
      .updateEquipmentLocation(id, MechLocation.CENTER_TORSO, [slot]);
  }
  return store;
}

const lasers = (store: ReturnType<typeof designWithCenterTorsoLasers>) =>
  store
    .getState()
    .equipment.filter((item) => item.equipmentId === 'medium-laser')
    .map((item) => item.location);
const CT = MechLocation.CENTER_TORSO;

describe('large engines', () => {
  it('lets a 75 ton design walk 6', () => {
    expect(getWalkMPRange(75).max).toBe(6);
    expect(getWalkMPRange(85).max).toBe(5);
    expect(getWalkMPRange(100).max).toBe(5);
  });

  it('counts 8 center torso engine slots in the build sum and in battle', () => {
    const engineType = EngineType.STANDARD;
    expect(calculateEngine(75, 450, engineType).criticalSlots).toBe(8);
    const manifest = buildStructuralCriticalSlotManifest({
      engineType,
      engineRating: 450,
    });
    expect(
      manifest.center_torso!.filter((slot) => slot.componentType === 'engine'),
    ).toHaveLength(8);
  });

  it('keeps New Mech starters at engine 400', () => {
    expect(mechTemplateFor(75, TechBase.INNER_SPHERE, 6).walkMP).toBe(5);
  });

  it('moves equipment out of the slots a rating above 400 takes', () => {
    const store = designWithCenterTorsoLasers(75, 5);
    expect(lasers(store)).toEqual([CT, CT]);
    store.getState().setEngineRating(450);
    expect(store.getState().engineRating).toBe(450);
    expect(lasers(store)).toEqual([undefined, undefined]);
  });

  it('keeps walk 6 from 65 to 75 tons and frees the two slots', () => {
    const store = designWithCenterTorsoLasers(65, 6);
    store.getState().setTonnage(75);
    expect(store.getState().engineRating).toBe(450);
    expect(lasers(store)).toEqual([undefined, undefined]);
  });

  it('takes the highest walk that fits when the kept one does not', () => {
    const store = designWithCenterTorsoLasers(65, 7);
    store.getState().setTonnage(75);
    expect(store.getState().engineRating).toBe(450);
    store.getState().setTonnage(95);
    expect(store.getState().engineRating).toBe(475);
  });

  it('leaves a compact engine and its slots alone', () => {
    const store = designWithCenterTorsoLasers(75, 5);
    store.getState().setEngineType(EngineType.COMPACT);
    store.getState().setEngineRating(450);
    expect(lasers(store)).toEqual([CT, CT]);
  });

  it('moves equipment when a gyro change meets a large engine', () => {
    const store = designWithCenterTorsoLasers(75, 5);
    store.getState().setGyroType(GyroType.COMPACT);
    store.getState().setEngineRating(450);
    // A compact gyro leaves slots 11 and 12 free around a large engine.
    expect(lasers(store)).toEqual([CT, CT]);
    store.getState().setGyroType(GyroType.STANDARD);
    expect(lasers(store)).toEqual([undefined, undefined]);
  });
});
