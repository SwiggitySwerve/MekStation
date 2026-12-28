/**
 * Artillery ranges count map sheets (ISArrowIV.java:56-59, LongTom.java:57-60):
 * the screens that list a weapon's range say so instead of naming hexes.
 */
import { render, renderHook, screen } from '@testing-library/react';
import React from 'react';

import type { IWeaponStatus } from '@/types/gameplay';

import { useSelectedWeaponMaxRange } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.weaponStateHooks';
import { WeaponRow } from '@/components/gameplay/WeaponRow';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';

import { weaponRanges, weaponRangeText } from '../weaponFacts';

const ARTILLERY = [
  ['arrow-iv-launcher', 8],
  ['clan-arrow-iv-launcher', 9],
  ['islongtom-registry', 30],
  ['cruisemissile50', 50],
] as const;

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});

const catalog = (id: string) => {
  const found = getEquipmentLookupService()
    .getAllEquipment()
    .find((item) => item.id === id);
  if (!found) throw new Error(`No catalog weapon "${id}"`);
  return found;
};

const status = (id: string): IWeaponStatus => {
  const weapon = catalog(id);
  return {
    id: `${id}-0`,
    name: weapon.name,
    location: 'right_torso',
    destroyed: false,
    firedThisTurn: false,
    heat: weapon.heat ?? 0,
    damage: weapon.damage ?? 0,
    ranges: weapon.ranges!,
  };
};

describe.each(ARTILLERY)('%s', (id, mapSheets) => {
  it('lists its range in map sheets in the compendium', () => {
    expect(weaponRangeText(catalog(id))).toBe(`${mapSheets} map sheets`);
    expect(weaponRanges(catalog(id))).toEqual([
      { label: 'Long', distance: `${mapSheets} map sheets` },
    ]);
  });

  it('draws the overlay as far as the gun reaches in hexes', () => {
    const { result } = renderHook(() =>
      useSelectedWeaponMaxRange({
        hasConfiguredWeaponList: true,
        operationalWeapons: [status(id)],
        selectedUnitPosition: { q: 0, r: 0 },
        attackRange: [],
        radius: 8,
      }),
    );
    expect(result.current).toBe(mapSheets * 17);
  });

  it('shows map sheets on the weapon row of a battle', () => {
    render(<WeaponRow weapon={status(id)} />);
    expect(screen.getByText(`${mapSheets} map sheets`)).toBeInTheDocument();
    expect(
      screen.getByText(`Range: ${mapSheets} map sheets`),
    ).toBeInTheDocument();
  });
});
