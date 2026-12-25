/**
 * The skirmish picker's weight filter takes a vehicle's class from the vehicle
 * owner (3.2.9), through the index mapper the catalog loads with; Mek-band
 * tonnage cuts (35/55/75) stay for BattleMechs.
 */

import {
  mapRawIndexEntry,
  type RawUnitIndexEntry,
} from '@/services/units/unitIndexMapper';

import { filterCatalog, type TonnageFilter } from '../UnitPicker.catalog';

function row(
  id: string,
  tonnage: number,
  extra: Partial<RawUnitIndexEntry> = {},
): RawUnitIndexEntry {
  return {
    id,
    chassis: id,
    model: 'A',
    tonnage,
    techBase: 'INNER_SPHERE',
    path: `${id}.json`,
    ...extra,
  };
}

const VEHICLES = [
  mapRawIndexEntry(row('tank-39', 39, { unitType: 'Vehicle' }), 'vehicles'),
  mapRawIndexEntry(row('tank-75', 75, { unitType: 'Vehicle' }), 'vehicles'),
  mapRawIndexEntry(row('tank-79', 79, { unitType: 'Vehicle' }), 'vehicles'),
  mapRawIndexEntry(row('tank-150', 150, { unitType: 'Vehicle' }), 'vehicles'),
  mapRawIndexEntry(
    row('hover-60', 60, { unitType: 'Support Vehicle', motionType: 'Hover' }),
    'vehicles',
  ),
];
const MECHS = [
  mapRawIndexEntry(row('mech-39', 39)),
  mapRawIndexEntry(row('mech-75', 75)),
  mapRawIndexEntry(row('mech-76', 76)),
];

function ids(catalog: typeof VEHICLES, tonnageFilter: TonnageFilter): string[] {
  return filterCatalog({
    catalog,
    selectedUnits: [],
    searchQuery: '',
    tonnageFilter,
  }).entries.map((entry) => entry.id);
}

describe('UnitPicker weight filter', () => {
  it.each<[TonnageFilter, string[]]>([
    ['light', ['tank-39']],
    ['medium', []],
    ['heavy', ['tank-75', 'tank-79', 'hover-60']],
    ['assault', ['tank-150']],
    ['all', ['tank-39', 'tank-75', 'tank-79', 'tank-150', 'hover-60']],
  ])('vehicles under %s: %j', (filter, expected) => {
    // A 39 t tank is Light and a 79 t tank Heavy (the Mek bands said Medium
    // and Assault; 75 t is Heavy under both); a 60 t hover is Large Support,
    // listed with Heavy.
    expect(ids(VEHICLES, filter)).toEqual(expected);
  });

  it.each<[TonnageFilter, string[]]>([
    ['light', []],
    ['medium', ['mech-39']],
    ['heavy', ['mech-75']],
    ['assault', ['mech-76']],
  ])('BattleMechs keep the Mek bands under %s: %j', (filter, expected) => {
    expect(ids(MECHS, filter)).toEqual(expected);
  });
});
