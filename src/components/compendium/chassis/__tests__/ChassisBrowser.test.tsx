import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IChassisEntry } from '@/types/unit/ChassisIndex';

import { WeightClass } from '@/types/enums/WeightClass';

import { ChassisBrowser } from '../ChassisBrowser';

const variant = {
  unitId: 'unit',
  name: 'Prime',
  weight: 55,
  techBase: 'CLAN',
  introductionYear: 2950,
  rulesLevel: null,
  role: null,
} as const;

const chassis: readonly IChassisEntry[] = [
  {
    id: 'battlemech:stormcrow',
    name: 'Stormcrow',
    aliases: ['Ryoken'],
    weights: [55],
    weightClasses: [WeightClass.MEDIUM],
    techBases: ['CLAN'],
    introductionYear: 2950,
    variants: [variant, { ...variant, unitId: 'unit-a', name: 'A' }],
  },
  {
    id: 'battlemech:wolfhound',
    name: 'Wolfhound',
    aliases: [],
    weights: [35, 40],
    weightClasses: [WeightClass.LIGHT, WeightClass.MEDIUM],
    techBases: ['INNER_SPHERE', 'MIXED'],
    introductionYear: 3028,
    variants: [variant],
  },
];

const row = (name: string) =>
  within(screen.getByRole('row', { name: new RegExp(name) }));

const show = () =>
  render(
    <ChassisBrowser
      index={{
        schemaVersion: 1,
        source: {
          path: '/data/units/battlemechs/index.json',
          version: '1',
          generatedAt: '2026-12-25',
        },
        totalVariants: 3,
        chassis,
      }}
    />,
  );

test('offers to clear the filters only while there are some', () => {
  show();
  const clear = () => screen.queryByRole('button', { name: 'Clear Filters' });
  expect(clear()).toBeNull();
  fireEvent.change(screen.getByLabelText('Weight Class'), {
    target: { value: WeightClass.LIGHT },
  });
  expect(screen.queryByText('Stormcrow')).toBeNull();
  clear()!.focus();
  fireEvent.click(clear()!);
  expect(screen.getByText('Stormcrow')).toBeTruthy();
  expect(clear()).toBeNull();
  // The keyboard goes on from the count, not from the top of the page.
  expect(document.activeElement).toBe(screen.getByRole('status'));
});

test('each chassis is one row that says what its variants share', () => {
  show();

  const crow = row('Stormcrow');
  expect(
    crow.getByRole('link', { name: 'Stormcrow' }).getAttribute('href'),
  ).toBe('/compendium/chassis?chassis=battlemech%3Astormcrow');
  for (const text of ['Ryoken', '2', '55 t', 'Medium', 'Clan']) {
    expect(crow.getByText(text)).toBeTruthy();
  }

  // A chassis whose variants differ shows every weight, class and technology.
  const hound = row('Wolfhound');
  for (const text of ['1', '35 / 40 t', 'Light', 'Medium', 'IS', 'Mixed']) {
    expect(hound.getByText(text)).toBeTruthy();
  }
});
