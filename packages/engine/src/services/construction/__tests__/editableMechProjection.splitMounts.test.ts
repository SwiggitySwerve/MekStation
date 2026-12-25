import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { normalizeUnitSaveEquipmentIds } from '@/unit-editor/unitSaveFingerprints';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '../editableMechProjection';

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

type RawUnit = {
  equipment: { id: string; location: string }[];
  criticalSlots: Record<string, (string | null)[]>;
};

const KING_CRAB = '3-succession-wars/standard/King Crab KGC-0000.json';
const TURKINA = '5-civil-war/standard/Turkina U.json';

const raw = (file: string): RawUnit =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', file),
      'utf8',
    ),
  );
const load = (source: RawUnit) =>
  new UnitLoaderService().mapToUnitState(parseUnit(source), true);
const project = (state: UnitState) =>
  buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
      state.id,
    ),
  );
const bv = (input: ReturnType<typeof project>) =>
  calculateUnitBV(input, input.id).bv;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const clearCells = (source: RawUnit, location: string, slots: number[]) => {
  for (const slot of slots) source.criticalSlots[location][slot] = null;
};
const occupancy = (input: ReturnType<typeof project>) =>
  Object.fromEntries(
    Object.entries(input.criticalSlots ?? {}).map(([location, slots]) => [
      location,
      slots.map((cell) => cell !== null && cell !== undefined),
    ]),
  );
const sortedEquipment = (input: ReturnType<typeof project>) =>
  [...input.equipment].sort((a, b) =>
    `${a.id}@${a.location}`.localeCompare(`${b.id}@${b.location}`),
  );
const mountAt = (state: UnitState, equipmentId: string, location: string) => {
  const mount = state.equipment.find(
    (item) => item.equipmentId === equipmentId && item.location === location,
  );
  if (!mount) throw new Error(`${equipmentId} missing at ${location}`);
  return mount;
};

describe('BV projection of split and spread mounts', () => {
  it('clears every split cell of a removed King Crab AC/20', () => {
    const state = load(raw(KING_CRAB));
    const cannon = mountAt(state, 'ac-20', MechLocation.LEFT_TORSO);
    expect(cannon.splitSlots).toEqual({
      location: MechLocation.LEFT_ARM,
      slots: range(4, 11),
    });
    state.equipment = state.equipment.filter((item) => item !== cannon);

    const fresh = raw(KING_CRAB);
    fresh.equipment.splice(0, 1);
    clearCells(fresh, 'LEFT_TORSO', [0, 1]);
    clearCells(fresh, 'LEFT_ARM', range(4, 11));

    expect(project(state)).toEqual(project(load(fresh)));
  });

  it('moves every split cell of a King Crab AC/20 to its new location', () => {
    const state = load(raw(KING_CRAB));
    const left = mountAt(state, 'ac-20', MechLocation.LEFT_TORSO);
    const right = mountAt(state, 'ac-20', MechLocation.RIGHT_TORSO);
    const laser = mountAt(state, 'large-laser', MechLocation.RIGHT_TORSO);
    state.equipment = state.equipment
      .filter((item) => item !== right && item !== laser)
      .map((item) =>
        item === left
          ? {
              ...item,
              location: MechLocation.RIGHT_TORSO,
              slots: [5, 6],
              splitSlots: {
                location: MechLocation.RIGHT_ARM,
                slots: range(4, 11),
              },
            }
          : item,
      );

    const fresh = raw(KING_CRAB);
    fresh.equipment = [
      { id: 'ac-20', location: 'RIGHT_TORSO' },
      { id: 'lrm-15', location: 'LEFT_TORSO' },
    ];
    clearCells(fresh, 'LEFT_TORSO', [0, 1]);
    clearCells(fresh, 'LEFT_ARM', range(4, 11));
    clearCells(fresh, 'RIGHT_TORSO', [0, 1, 2, 3]);
    fresh.criticalSlots.RIGHT_TORSO[5] = 'Autocannon/20';
    fresh.criticalSlots.RIGHT_TORSO[6] = 'Autocannon/20';
    const freshState = load(fresh);
    expect(
      mountAt(freshState, 'ac-20', MechLocation.RIGHT_TORSO),
    ).toMatchObject({
      slots: [5, 6],
      splitSlots: { location: MechLocation.RIGHT_ARM, slots: range(4, 11) },
    });

    // An edited mount is written under its editor name, so compare which cells are occupied.
    const edited = project(state);
    const expected = project(freshState);
    expect(occupancy(edited)).toEqual(occupancy(expected));
    expect(sortedEquipment(edited)).toEqual(sortedEquipment(expected));
    expect(bv(edited)).toBe(bv(expected));
  });

  it('clears every spread cell of removed Turkina U Talons', () => {
    const state = load(raw(TURKINA));
    const talons = state.equipment.find(
      (item) => item.equipmentId === 'talons',
    );
    expect(talons?.spreadSlots).toHaveLength(1);
    state.equipment = state.equipment.filter((item) => item !== talons);

    const fresh = raw(TURKINA);
    fresh.equipment = fresh.equipment.filter((item) => item.id !== 'talons');
    clearCells(fresh, 'LEFT_LEG', [4, 5]);
    clearCells(fresh, 'RIGHT_LEG', [4, 5]);

    expect(project(state)).toEqual(project(load(fresh)));
  });

  it('rewrites a mount whose rear flag changed, under the live rear marker', () => {
    const state = load(raw(KING_CRAB));
    const laser = mountAt(state, 'large-laser', MechLocation.RIGHT_TORSO);
    const before = project(state);
    state.equipment = state.equipment.map((item) =>
      item === laser ? { ...item, isRearMounted: true } : item,
    );
    const rearCells = (input: ReturnType<typeof project>) =>
      Object.values(input.criticalSlots ?? {})
        .flat()
        .filter((cell) => cell?.endsWith(' (R)'));
    const flipped = project(state);
    expect(rearCells(before)).toHaveLength(0);
    expect(rearCells(flipped)).toHaveLength(laser.slots?.length ?? 0);
    expect(occupancy(flipped)).toEqual(occupancy(before));
    expect(
      flipped.equipment.filter((item) => item.id === 'large-laser'),
    ).toEqual([
      expect.objectContaining({ location: expect.stringMatching(/ \(R\)$/) }),
    ]);
  });
});

describe('BV projection with save-fingerprint equipment ids', () => {
  it.each([KING_CRAB, TURKINA, '4-clan-invasion/advanced/Atlas AS7-S2.json'])(
    'projects renamed equipment ids like the original ids: %s',
    (file) => {
      const state = load(raw(file));
      // getUnitLibraryFingerprint renames live ids to equipment-N and leaves bvContext alone.
      const renamed: UnitState = {
        ...state,
        equipment: normalizeUnitSaveEquipmentIds(state.equipment),
      };
      expect(renamed.equipment.map((item) => item.instanceId)).not.toEqual(
        state.equipment.map((item) => item.instanceId),
      );

      expect(project(renamed)).toEqual(project(state));
    },
  );
});
