/**
 * Phase 1.2.3a: cells supply ammunition, bays and heat sinks only to a summary
 * that relies on cells for placement (RULES.md, "Shared callable recovery
 * dispatcher"). An editor document lists every installation with its slots,
 * so a source-only heat sink it writes back must not reopen as a mount.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { Era } from '@/types/temporal/Era';
import { HEAT_SINK_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import { logger } from '@/utils/logger';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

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

const BATTLEMECHS = join(process.cwd(), 'public/data/units/battlemechs');
const loader = new UnitLoaderService();
const readUnit = (file: string) =>
  JSON.parse(readFileSync(join(BATTLEMECHS, `${file}.json`), 'utf8')) as {
    id?: string;
    equipment?: unknown[];
    criticalSlots?: Record<string, (string | null)[]>;
  };
const load = (file: string, isCanonical = true) =>
  loader.mapToUnitState(parseUnit(readUnit(file)), isCanonical);
function saveAndReopen(state: UnitState) {
  const saved = serializeCustomUnitState(state, {
    id: 'summary-cell-supplement',
    chassis: state.chassis,
    variant: state.model,
    era: Era.LATE_SUCCESSION_WARS,
  });
  const reopened = loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
  return { saved, reopened };
}

const ids = (state: UnitState) =>
  state.equipment.map((e) => e.equipmentId).sort();
const sinkMounts = (state: UnitState) =>
  state.equipment
    .filter((e) => HEAT_SINK_EQUIPMENT_IDS.includes(e.equipmentId))
    .map((e) => `${e.location}|${e.slots?.join(',')}`)
    .sort();
const sourceOnly = (state: UnitState) =>
  (state.bvContext?.sourceOnlySlots ?? [])
    .map(({ text, location, slot }) => `${location}|${slot}|${text}`)
    .sort();

/** Catalog designs with no equipment summary whose cells hold heat sinks. */
const EMPTY_SUMMARY_SINK_DESIGNS = (
  readdirSync(BATTLEMECHS, { recursive: true }) as string[]
)
  .filter((path) => path.endsWith('.json'))
  .map((path) => path.replace(/\\/g, '/').slice(0, -'.json'.length))
  .filter((file) => {
    const raw = readUnit(file);
    return (
      !!raw.id &&
      (raw.equipment ?? []).length === 0 &&
      Object.values(raw.criticalSlots ?? {}).some((slots) =>
        slots.some((token) => !!token && /heat ?sink/i.test(token)),
      )
    );
  })
  .sort();

it('reopens a custom Atlas with every installed heat sink and warns only about real unknowns', () => {
  const stock = load('2-star-league/standard/Atlas AS7-D');
  const warn = jest.spyOn(logger, 'warn');
  try {
    const { saved, reopened } = saveAndReopen(stock);
    expect(sinkMounts(stock)).toHaveLength(8);
    expect(sinkMounts(reopened)).toEqual(sinkMounts(stock));
    expect(reopened.heatSinkCount).toBe(stock.heatSinkCount);
    expect(
      reopened.equipment
        .filter((m) => m.equipmentId === 'single-heat-sink')
        .map((m) => m.weight),
    ).toEqual(
      stock.equipment
        .filter((m) => m.equipmentId === 'single-heat-sink')
        .map((m) => m.weight),
    );
    expect(ids(reopened)).toEqual(ids(stock));
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining(
        'Equipment not found in database: single-heat-sink',
      ),
    );
    const document = parseUnit(JSON.parse(JSON.stringify(saved)));
    const unknown = 'unrecognized-test-mount';
    const broken = loader.mapToUnitState(
      {
        ...document,
        equipment: [
          ...(document.equipment ?? []),
          { id: unknown, location: 'Unallocated' },
        ],
      },
      false,
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`Equipment not found in database: ${unknown}`),
    );
    expect(broken.failedEquipment).toContain(unknown);
  } finally {
    warn.mockRestore();
  }
});

it('pins the empty-summary heat sink census: 9 designs', () => {
  expect(EMPTY_SUMMARY_SINK_DESIGNS).toHaveLength(9);
  expect(EMPTY_SUMMARY_SINK_DESIGNS).toContain(
    '4-clan-invasion/advanced/Heavy Lifter HCL-1 CargoMech',
  );
});

it.each(EMPTY_SUMMARY_SINK_DESIGNS)(
  'repeated saves add no heat sink and keep source cells: %s',
  (file) => {
    const state = load(file);
    const first = saveAndReopen(state);
    const second = saveAndReopen(first.reopened);
    for (const reopened of [first.reopened, second.reopened]) {
      expect(ids(reopened)).toEqual(ids(state));
      expect(sinkMounts(reopened)).toEqual(sinkMounts(state));
      expect(sourceOnly(reopened)).toEqual(sourceOnly(state));
      expect(reopened.heatSinkCount).toBe(state.heatSinkCount);
    }
    expect(second.saved.criticalSlots).toEqual(first.saved.criticalSlots);
  },
);

it('an unallocated entry does not make the cells supply heat sinks: Jabberwocky JAW-65A', () => {
  // As a saved design; the published unit mounts its two heat sinks.
  const state = load(
    '1-age-of-war/advanced/Jabberwocky JAW-65A EngineerMech',
    false,
  );
  expect(sourceOnly(state)).toEqual(
    expect.arrayContaining([
      'Left Torso|0|Heat Sink',
      'Right Torso|0|Heat Sink',
    ]),
  );
  // Unrelated edit: unassign the spot welder, the only listed entry.
  const edited: UnitState = {
    ...state,
    equipment: state.equipment.map((e) =>
      e.equipmentId === 'spot-welder'
        ? { ...e, location: undefined, slots: undefined }
        : e,
    ),
  };
  const { saved, reopened } = saveAndReopen(edited);
  expect(saved.equipment?.map((e) => [e.id, e.location])).toEqual([
    ['spot-welder', 'Unallocated'],
  ]);
  expect(sinkMounts(reopened)).toEqual([]);
  expect(sourceOnly(reopened)).toEqual(
    expect.arrayContaining([
      'Left Torso|0|Heat Sink',
      'Right Torso|0|Heat Sink',
    ]),
  );
});

it('a catalog summary still takes its heat sinks from cells, and a save keeps them: Banshee BNC-3E', () => {
  const state = load('1-age-of-war/standard/Banshee BNC-3E');
  expect(sinkMounts(state)).toEqual(['Right Leg|4']);
  const first = saveAndReopen(state);
  const second = saveAndReopen(first.reopened);
  expect(sinkMounts(first.reopened)).toEqual(['Right Leg|4']);
  expect(sinkMounts(second.reopened)).toEqual(['Right Leg|4']);
  expect(ids(second.reopened)).toEqual(ids(state));
});
