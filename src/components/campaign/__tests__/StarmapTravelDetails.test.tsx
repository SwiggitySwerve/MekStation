import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { loadStarMap } from '@/lib/starmap/starMap';
import { buildStarmapSystemLens } from '@/lib/starmap/starmapTravelLenses';
import { createCampaign } from '@/types/campaign/Campaign';

import { StarmapLensDetails } from '../StarmapTravelDetails';

const RING = 'No published source';
const RING_LINE = 'Values marked with a ring have no published source.';
const PLANET_ROWS = ['Gravity', 'Air', 'Temperature', 'Water', 'Life'];

beforeAll(loadStarMap);

function show(systemId: string, year: number): HTMLElement {
  const campaign = {
    ...createCampaign('Survey Company', 'Davion'),
    currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
  };
  return render(
    <StarmapLensDetails
      lens={buildStarmapSystemLens(campaign, systemId)}
      isCurrentSystem={false}
    />,
  ).container;
}

const row = (label: string): HTMLElement =>
  screen.getByText(label, { selector: 'dt' }).parentElement!;
const textOf = (label: string): string =>
  row(label)
    .querySelector('dd')!
    .textContent!.replace(/\u00a0/g, ' ');
const ringed = (): string[] =>
  PLANET_ROWS.filter((label) =>
    within(row(label)).queryByRole('img', { name: RING }),
  );

it('shows a published world without any ring', () => {
  const panel = show('galatea', 3025);
  expect(PLANET_ROWS.map(textOf)).toEqual([
    '1 G',
    'Breathable',
    'Hot, 55 °C at the equator',
    '35% water',
    'Up to mammals',
  ]);
  expect(ringed()).toEqual([]);
  expect(panel).not.toHaveTextContent(RING_LINE);
  expect(screen.queryByText('Abandoned Since')).toBeNull();
  expect(screen.queryByText('Planet', { selector: 'dt' })).toBeNull();
});

it('rings every unpublished value and explains the ring once', () => {
  show('aalzorg', 3025);
  expect(PLANET_ROWS.map(textOf)).toEqual([
    '1.02 G',
    'Thin Air',
    'Warm, 31 °C at the equator',
    '37% water',
    'Up to birds',
  ]);
  expect(ringed()).toEqual(PLANET_ROWS);
  expect(screen.getAllByText(RING_LINE)).toHaveLength(1);
  expect(textOf('Abandoned Since')).toBe('2794');
});

it('says what nobody recorded instead of the battle default', () => {
  const panel = show('trelleborg', 3050);
  expect(PLANET_ROWS.map(textOf)).toEqual([
    '1.32 G',
    'Very High Pressure, Poisonous Toxic Air',
    'Not Recorded',
    'Not Recorded',
    'Not Recorded',
  ]);
  expect(ringed()).toEqual(['Gravity', 'Air']);
  expect(panel).not.toHaveTextContent('-100');
  expect(panel).not.toHaveTextContent('Extreme Cold');
});

it('rings breathable air whose taint no book gives', () => {
  show('albiero', 3025);
  expect(textOf('Air')).toBe('Breathable');
  expect(ringed()).toEqual(['Air']);
});

it('keeps 0 °C and says when gravity is not recorded', () => {
  show('rest-stop', 3025);
  expect(textOf('Gravity')).toBe('Not Recorded');
  expect(textOf('Temperature')).toBe('Cold, 0 °C at the equator');
});

it('says Salonika has no recorded gravity', () => {
  show('salonika', 3055);
  expect(textOf('Gravity')).toBe('Not Recorded');
});
