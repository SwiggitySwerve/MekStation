/**
 * Phase 2.2: MASC beside a Supercharger on a mixed-tech mech keeps both
 * read-only movement systems through a save and a reopen.
 *
 * Pinned MegaMek 48fcb2f64: `Entity.java:18952-18980` finds MASC by each
 * mount's own F_MASC flag, never the unit's tech base; `MiscType.java:2161-2171`
 * gives Clan MASC (CLMASC) that flag; `MPBoosters.java:79-91` runs a mech with
 * both at ceil(walk * 2.5).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import type { IRawSerializedUnit } from '../types';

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

type Grid = Record<string, (string | null)[]>;
const loader = new UnitLoaderService();
const catalog = (file: string): IRawSerializedUnit =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
      'utf8',
    ),
  );
const save = (state: UnitState) =>
  JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'masc-supercharger-reopen',
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      }),
    ),
  );
const runMPAndBV = (state: UnitState) => {
  const input = buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
    ),
  );
  const result = calculateUnitBV(input, input.id);
  return { runMP: result.breakdown?.runMP, bv: result.bv };
};
const mobility = (state: UnitState) =>
  (state.bvContext?.sourceOnlySlots ?? [])
    .filter((cell) => cell.kind === 'mobility')
    .map(({ location, slot, text }) => `${location}:${slot}:${text}`)
    .sort();

const isMovementCell = (token: string | null): token is string =>
  !!token && /^(CLMASC|ISMASC|Supercharger)( \(OMNIPOD\))?$/.test(token);

it.each([
  ['6-dark-age/experimental/Deimos E', 8],
  ['6-dark-age/experimental/Stormwolf A', 15],
  ['6-dark-age/advanced/Rime Otter C', 13],
  ['6-dark-age/experimental/Charger C', 13],
] as const)(
  'keeps Clan MASC and the Supercharger through save and reopen: %s',
  (file, runMP) => {
    const source = catalog(file);
    expect(source.techBase).toBe('MIXED');
    // The catalog's movement cells, keyed by the saved grid's location names.
    const loaded = loader.mapToUnitState(parseUnit(source), true);
    const cells = mobility(loaded);
    expect(cells.some((cell) => cell.includes(':CLMASC'))).toBe(true);
    expect(cells.some((cell) => cell.includes(':Supercharger'))).toBe(true);
    // Every catalog MASC and Supercharger cell is read-only.
    expect(cells.length).toBe(
      Object.values(source.criticalSlots as Grid)
        .flat()
        .filter(isMovementCell).length,
    );
    expect(
      (loaded.unrecoveredCriticalSlots ?? []).filter((cell) =>
        isMovementCell(cell.text),
      ),
    ).toEqual([]);

    const document = save(loaded);
    for (const cell of cells) {
      const [location, slot, ...text] = cell.split(':');
      expect(document.criticalSlots[location][Number(slot)]).toBe(
        text.join(':'),
      );
    }

    const reopened = loader.mapToUnitState(parseUnit(document), false);
    expect(mobility(reopened)).toEqual(cells);
    const before = runMPAndBV(loaded);
    expect(before.runMP).toBe(runMP);
    expect(runMPAndBV(reopened)).toEqual(before);
  },
);

const INDUSTRIAL_TSM = 'Industrial TSM';
// Charger C's Left Torso holds Supercharger at 4 and CLMASC at 5-7.
it.each([
  ['Inner Sphere MASC beside Clan MASC', [5], 'ISMASC'],
  ['Industrial TSM in place of MASC', [5, 6, 7], INDUSTRIAL_TSM],
] as const)(
  'leaves %s and a Supercharger in the loss list',
  (_name, slots, token) => {
    const source = catalog('6-dark-age/experimental/Charger C');
    const grid = Object.fromEntries(
      Object.entries(source.criticalSlots as Grid).map(([key, row]) => [
        key,
        [...row],
      ]),
    );
    for (const slot of slots) {
      expect(grid.LEFT_TORSO[slot]).toBe('CLMASC');
      grid.LEFT_TORSO[slot] = token;
    }
    const state = loader.mapToUnitState(
      parseUnit({ ...source, criticalSlots: grid }),
      true,
    );
    expect(mobility(state)).toEqual([]);
    expect(
      (state.unrecoveredCriticalSlots ?? [])
        .filter((cell) => cell.location === 'Left Torso')
        .map((cell) => [cell.slot, cell.text]),
    ).toEqual([4, 5, 6, 7].map((slot) => [slot, grid.LEFT_TORSO[slot]]));
  },
);
