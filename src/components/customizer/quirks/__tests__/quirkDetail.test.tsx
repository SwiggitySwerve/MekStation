/**
 * Quirks whose file value carries a detail: Obsolete its years, a chassis
 * torso mount its locations. Added on the card, saved, reopened, exported to
 * MTF and imported again.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import { getMTFExportService } from '@/services/conversion/MTFExportService';
import { MTFParserService } from '@/services/conversion/MTFParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
import { yearsObsolete } from '@/utils/gameplay/quirkModifiers/campaignQuirks';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DesignQuirksCard } from '../DesignQuirksCard';

jest.unmock('@/services/conversion/MTFExportService');
jest.unmock('@/services/conversion/MTFParserService');
// The browser fetches the equipment catalog; Jest reads it from disk.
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
beforeEach(() => localStorage.clear());

const load = (file: unknown) =>
  new UnitLoaderService().mapToUnitState(parseUnit(file), false);

const save = (state: UnitState) =>
  JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'custom-quirks',
        chassis: state.chassis,
        variant: 'Quirked',
        era: Era.STAR_LEAGUE,
      }),
    ),
  ) as Record<string, unknown> & { quirks?: string[] };

/** The quirks an MTF export of the saved design imports with. */
function throughMtf(saved: Record<string, unknown>): readonly string[] {
  const exported = getMTFExportService().export(saved as never);
  expect(exported.errors).toEqual([]);
  const parsed = new MTFParserService().parse(exported.content!);
  return (parsed.unit as { quirks?: string[] }).quirks ?? [];
}

function setup(state: UnitState) {
  const store = createUnitStore(state);
  render(
    <UnitStoreContext.Provider value={store}>
      <DesignQuirksCard />
    </UnitStoreContext.Provider>,
  );
  const choose = (value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name: 'Unit Quirk' }), {
      target: { value },
    });
  const add = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Add Unit Quirk' }));
  const years = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Years' }), {
      target: { value },
    });
  const tick = (name: string) =>
    fireEvent.click(screen.getByRole('checkbox', { name }));
  const offered = () =>
    Array.from(
      screen
        .getByRole('combobox', { name: 'Unit Quirk' })
        .querySelectorAll('option'),
      (option) => option.value,
    );
  return { store, choose, add, years, tick, offered };
}

const design = () =>
  createDefaultUnitState({
    id: 'new-design',
    name: 'New',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });

it('adds Obsolete with its years, which survive save, reopen and MTF', () => {
  const card = setup(load(atlas));
  card.choose('obsolete');
  card.years('2950, 3146');
  card.add();

  const saved = save(card.store.getState());
  expect(saved.quirks).toContain('obsolete:2950,3146');
  expect(screen.getByText('Obsolete (2950, Made Again 3146)')).toBeVisible();
  expect(save(load(saved)).quirks).toEqual(saved.quirks);
  expect(throughMtf(saved)).toEqual(saved.quirks);
  // The campaign reads the same value.
  expect(yearsObsolete(saved.quirks!, 3000)).toBe(50);
  expect(yearsObsolete(saved.quirks!, 3150)).toBeUndefined();
  expect(card.offered()).not.toContain('obsolete');
});

it.each([
  ['', 'Enter the year production stopped.'],
  ['soon', 'Write each year as four digits, separated by commas.'],
  ['295', 'Write each year as four digits, separated by commas.'],
  ['3146, 2950', 'Each year must be later than the one before it.'],
])('refuses the Obsolete years "%s" in plain words', (typed, message) => {
  const card = setup(load(atlas));
  const before = card.store.getState().quirks;
  card.choose('obsolete');
  card.years(typed);
  card.add();

  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(card.store.getState().quirks).toBe(before);
});

it('gives the two-way chassis mount its torsos, all three unless changed', () => {
  const card = setup(design());
  card.choose('directional_torso_mount');
  for (const name of ['Left Torso', 'Center Torso', 'Right Torso'])
    expect(screen.getByRole('checkbox', { name })).toBeChecked();
  card.tick('Center Torso');
  card.tick('Head');
  card.add();

  const saved = save(card.store.getState());
  expect(saved.quirks).toEqual(['directional_torso_mount:H LT RT']);
  expect(
    screen.getByText('Directional Torso Mount (Head, Left Torso, Right Torso)'),
  ).toBeVisible();
  expect(throughMtf(saved)).toEqual(saved.quirks);
  expect(save(load(saved)).quirks).toEqual(saved.quirks);
});

it('offers the all-round mount to a four-legged design only', () => {
  const biped = setup(design());
  expect(biped.offered()).not.toContain('directional_torso_mount_360');
});

it('adds the all-round mount of a four-legged design with its locations', () => {
  const card = setup({
    ...design(),
    configuration: MechConfiguration.QUAD,
  });
  card.choose('directional_torso_mount_360');
  card.add();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Choose at least one location.',
  );
  card.tick('Right Torso');
  card.tick('Left Torso');
  card.add();

  expect(save(card.store.getState()).quirks).toEqual([
    'directional_torso_mount_360:LT RT',
  ]);
  expect(
    screen.getByText('Directional Torso Mount (360) (Left Torso, Right Torso)'),
  ).toBeVisible();
});
