/**
 * An XXL engine's side-torso slots follow the engine's own tech side.
 *
 * MegaMek 48fcb2f64 Engine.java:650-687 (getSideTorsoCriticalSlots): Inner
 * Sphere 6 per side, Clan 4, halved on a superheavy.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getEngineSlots } from '@/services/printing/recordsheet/criticalSlotUtils';
import {
  parseUnit,
  UnitLoaderService,
} from '@/services/units/unitLoaderService';
import { hydrateCriticalSlotManifestFromFullUnit } from '@/simulation/runner/UnitHydrationCriticalSlots';
import { mergeUnitDraftState } from '@/stores/unit/mergeUnitDraftState';
import { createUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import {
  TechBaseComponent,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { calculateEngine } from '@/utils/construction/constructionRules/components';
import { getFixedSlotIndices } from '@/utils/construction/slotOperations';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { isFrameSlotId } from '@/utils/equipment/frameSlots';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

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

const UNITS = join(process.cwd(), 'public/data/units/battlemechs');
const PREY_SEEKER = '6-dark-age/experimental/Prey Seeker PY-SR20.json';
const read = (file: string) =>
  JSON.parse(readFileSync(join(UNITS, file), 'utf8'));
const open = (document: unknown): UnitState =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(document))),
    true,
  );
const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'custom-xxl',
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
const reserved = (state: UnitState, location = MechLocation.LEFT_TORSO) =>
  [
    ...getFixedSlotIndices(
      location,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.configuration,
    ),
  ].length;
const issues = (state: UnitState) =>
  getEquipmentSlotIssues(
    state.equipment,
    state.configuration,
    state.engineType,
    state.engineRating,
    state.gyroType,
    state.armActuators,
    state.cockpitType,
  ).map((issue) => issue.message);

describe('XXL engine side-torso slots', () => {
  it.each([
    ['Inner Sphere', PREY_SEEKER, 6],
    ['mixed, Clan engine', '5-civil-war/standard/Cephalus Prime.json', 4],
    ['mixed, IS engine', '5-civil-war/standard/Prowler PWR-1X.json', 6],
  ])('%s: the editor reserves the slots of the source sheet', (_, file, n) => {
    const state = open(read(file));
    expect(reserved(state)).toBe(n);
    expect(reserved(state, MechLocation.RIGHT_TORSO)).toBe(n);
    // The side survives a library save and reopen.
    expect(reserved(open(save(state)))).toBe(n);
  });

  it.each([
    [TechBase.INNER_SPHERE, 'INNER_SPHERE', 75, 6],
    [TechBase.CLAN, 'CLAN', 75, 4],
    [TechBase.INNER_SPHERE, 'INNER_SPHERE', 150, 3],
    [TechBase.CLAN, 'CLAN', 150, 2],
  ])(
    '%s at %s, %i tons: combat without a printed layout uses %i',
    (_, techBase, tonnage, n) => {
      const manifest = hydrateCriticalSlotManifestFromFullUnit({
        id: 'custom-xxl',
        unitType: 'BattleMech',
        techBase,
        tonnage,
        engine: { type: 'XXL', rating: 300 },
        gyro: { type: 'STANDARD' },
        criticalSlots: { 'Left Arm': ['Medium Laser'] },
      } as unknown as IFullUnit);
      for (const torso of ['left_torso', 'right_torso'])
        expect(
          manifest?.[torso]?.filter((slot) => slot.componentType === 'engine'),
        ).toHaveLength(n);
    },
  );

  it.each([
    ['INNER_SPHERE', 'CLAN', 4],
    ['CLAN', 'INNER_SPHERE', 6],
  ])(
    'combat follows the engine of a mixed design: chassis %s, engine %s',
    (chassis, engine, n) => {
      const manifest = hydrateCriticalSlotManifestFromFullUnit({
        id: 'custom-mixed-xxl',
        unitType: 'BattleMech',
        techBase: 'MIXED',
        componentTechBases: { chassis, engine },
        tonnage: 75,
        engine: { type: 'XXL', rating: 300 },
        gyro: { type: 'STANDARD' },
        criticalSlots: { 'Left Arm': ['Medium Laser'] },
      } as unknown as IFullUnit);
      expect(
        manifest?.left_torso?.filter((slot) => slot.componentType === 'engine'),
      ).toHaveLength(n);
    },
  );

  it.each([
    ['XXL', 'INNER_SPHERE', 6],
    ['XXL Engine', 'Inner Sphere', 6],
    ['XXL', 'CLAN', 4],
    ['XL', 'INNER_SPHERE', 3],
    ['XL', 'CLAN', 2],
    ['XL Engine (Clan)', 'Clan', 2],
    ['Light Engine', 'Inner Sphere', 2],
    ['Standard Fusion', 'Inner Sphere', 0],
  ])('the record sheet prints a %s (%s) with %i', (type, techBase, n) => {
    expect(getEngineSlots(type, 300, techBase, 75).sideTorso).toBe(n);
  });

  it('counts the construction step total from the same number', () => {
    const total = (tons: number) =>
      calculateEngine(tons, 300, EngineType.XXL).criticalSlots;
    expect(total(75) - 6).toBe(12);
    expect(total(150) - 6).toBe(6);
  });

  it('changing the engine side keeps the XXL engine and its mounts', () => {
    const store = createUnitStore(open(read(PREY_SEEKER)));
    store.getState().setTechBaseMode(TechBaseMode.MIXED);
    const mounts = store.getState().equipment;
    const switchTo = (side: TechBase) =>
      store.getState().setComponentTechBase(TechBaseComponent.ENGINE, side);
    switchTo(TechBase.CLAN);
    expect(reserved(store.getState())).toBe(4);
    switchTo(TechBase.INNER_SPHERE);
    expect(reserved(store.getState())).toBe(6);
    expect(store.getState().engineType).toBe(EngineType.XXL);
    expect(store.getState().equipment).toEqual(mounts);
  });

  it('a draft written before the sides were separate reopens on its own side', () => {
    const current = open(read(PREY_SEEKER));
    const draft = (engine: TechBase) =>
      mergeUnitDraftState(current, {
        engineType: EngineType.XXL,
        componentTechBases: { ...current.componentTechBases, engine },
      });
    expect(reserved(draft(TechBase.CLAN))).toBe(4);
    expect(reserved(draft(TechBase.INNER_SPHERE))).toBe(6);
  });

  it('a design saved with 3 engine slots keeps its mounts and reports the overlap', () => {
    const state = open(read(PREY_SEEKER));
    const [first, ...rest] = state.equipment.filter(
      (item) => item.location === MechLocation.LEFT_TORSO,
    );
    expect(first).toBeDefined();
    // What the editor allowed while it reserved only slots 1 to 3.
    const old: UnitState = {
      ...state,
      bvContext: undefined,
      equipment: state.equipment
        .filter(
          (item) => !rest.includes(item) || isFrameSlotId(item.equipmentId),
        )
        .map((item) =>
          item === first
            ? {
                ...item,
                slots: Array.from(
                  { length: item.criticalSlots },
                  (_, i) => 3 + i,
                ),
              }
            : item,
        ),
    };
    const opened = open(save(old));
    const mount = opened.equipment.find(
      (item) =>
        item.equipmentId === first.equipmentId &&
        item.location === MechLocation.LEFT_TORSO,
    );
    expect(opened.equipment).toHaveLength(old.equipment.length);
    expect(mount?.slots?.[0]).toBe(3);
    expect(issues(opened)).toContain(
      `${mount?.name} overlaps a fixed system in Left Torso, slot 4.`,
    );
    // Saving it again without an edit changes nothing.
    expect(save(opened).criticalSlots).toEqual(save(old).criticalSlots);
  });
});
