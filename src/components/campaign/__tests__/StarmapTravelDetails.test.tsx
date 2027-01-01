import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';

import { loadStarMap } from '@/lib/starmap/starMap';
import { buildStarmapSystemLens } from '@/lib/starmap/starmapTravelLenses';
import { createCampaign } from '@/types/campaign/Campaign';

import {
  StarmapLensDetails,
  StarmapPreviewDetails,
} from '../StarmapTravelDetails';

const NOTE = '† Not from a published book.';
const PLANET_ROWS = [
  'Gravity',
  'Atmosphere',
  'Temperature',
  'Water',
  'Highest Life',
];
const MARKED_ROWS = [...PLANET_ROWS, 'HPG Station'];

beforeAll(loadStarMap);

function show(
  systemId: string,
  year: number,
  isCurrentSystem = false,
): HTMLElement {
  const campaign = {
    ...createCampaign('Survey Company', 'Davion'),
    currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
  };
  return render(
    <StarmapLensDetails
      lens={buildStarmapSystemLens(campaign, systemId)}
      isCurrentSystem={isCurrentSystem}
    />,
  ).container;
}

const row = (label: string): HTMLElement =>
  screen.getByText(label, { selector: 'dt' }).parentElement!;
/** What a reader sees, the mark included. */
const textOf = (label: string): string => {
  const shown = row(label).querySelector('dd')!.cloneNode(true) as HTMLElement;
  shown.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
  return shown.textContent!.replace(/\u00a0/g, ' ').replace('†', '');
};
const marked = (): string[] =>
  MARKED_ROWS.filter((label) => row(label).textContent!.includes('†'));

it('shows a published world without any mark', () => {
  const panel = show('galatea', 3025);
  expect(MARKED_ROWS.map(textOf)).toEqual([
    '1 G',
    'Breathable',
    'Hot, 55 °C at the equator',
    '35%',
    'Mammals',
    'Class A',
  ]);
  expect(marked()).toEqual([]);
  expect(panel).not.toHaveTextContent(NOTE);
  expect(screen.queryByText('Abandoned Since')).toBeNull();
  expect(screen.queryByText('Planet', { selector: 'dt' })).toBeNull();
});

it('puts the planet under its own heading in one column', () => {
  show('galatea', 3025);
  const heading = screen.getByRole('heading', { name: 'Planet' });
  const list = heading.parentElement!.querySelector('dl')!;
  expect(list.className).not.toMatch(/grid-cols/);
  expect(
    Array.from(list.querySelectorAll('dt'), (term) => term.textContent),
  ).toEqual(PLANET_ROWS);
});

it('shows the HPG station with the facts that decide about work', () => {
  show('galatea', 3025);
  const facts = row('Contracts').parentElement!;
  expect(facts).toContainElement(row('HPG Station'));
  expect(facts).not.toContainElement(row('Gravity'));
});

it('explains a mark on a phone only while the marked row shows', () => {
  // Albiero's air is marked and folded away; Trelleborg's station is not.
  show('albiero', 3025);
  expect(screen.getByText(/Not from a published book/)).toHaveClass(
    'max-sm:hidden',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Planet' }));
  expect(screen.getByText(/Not from a published book/)).not.toHaveClass(
    'max-sm:hidden',
  );
  cleanup();
  show('trelleborg', 3050);
  expect(screen.getByText(/Not from a published book/)).not.toHaveClass(
    'max-sm:hidden',
  );
});

it('marks every unpublished value with a dagger and explains it once', () => {
  const panel = show('aalzorg', 3025);
  expect(MARKED_ROWS.map(textOf)).toEqual([
    '1.02 G',
    'Thin',
    'Warm, 31 °C at the equator',
    '37%',
    'Birds',
    'None',
  ]);
  expect(marked()).toEqual(MARKED_ROWS);
  expect(panel.textContent!.split(NOTE)).toHaveLength(2);
  // Read out as words, not as the sign.
  expect(within(row('Water')).getByText('†')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(within(row('Water')).getByText('no published source')).toHaveClass(
    'sr-only',
  );
  expect(within(panel).queryByRole('img')).toBeNull();
  expect(textOf('Abandoned Since')).toBe('2794');
});

it('says how battles play a temperature nobody recorded', () => {
  const panel = show('trelleborg', 3050);
  expect(MARKED_ROWS.map(textOf)).toEqual([
    '1.32 G',
    'Very High Pressure, Toxic',
    'Not Recorded, Plays as Extreme Cold',
    'Not Recorded',
    'Not Recorded',
    'Class A',
  ]);
  // The station of 3049 is a bare value in the source.
  expect(marked()).toEqual(['Gravity', 'Atmosphere', 'HPG Station']);
  expect(panel).not.toHaveTextContent('-100');
});

it('marks breathable air whose taint no book gives', () => {
  show('albiero', 3025);
  expect(textOf('Atmosphere')).toBe('Breathable');
  expect(marked()).toEqual(['Atmosphere']);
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

/** A journey of `jumps` jumps, with only what the route list reads. */
const journey = (jumps: number): IStarmapTravelPreview =>
  ({
    distanceLy: jumps * 30,
    routeLegs: Array.from({ length: jumps }, (_, index) => ({
      index: index + 1,
      toLabel: `Stop ${index + 1}`,
      distanceLy: 30,
    })),
    routeContracts: [],
    deadlineWarnings: [],
    progressSummary: {
      repairProgressUnits: 0,
      repairCompletedEvents: 0,
      repairBlockedUnits: 0,
      medicalSummary: 'none',
    },
  }) as unknown as IStarmapTravelPreview;

const stops = (): (string | undefined)[] =>
  screen
    .getAllByTestId('starmap-route-leg')
    .map((item) => /Stop \d+/.exec(item.textContent!)?.[0]);

const list = () => screen.getByTestId('starmap-route');
const showAll = (name: RegExp = /Show/) =>
  screen.queryByRole('button', { name });

it('shows the first three stops and the last of a long route', () => {
  render(<StarmapPreviewDetails preview={journey(29)} />);
  expect(stops()).toEqual(['Stop 1', 'Stop 2', 'Stop 3', 'Stop 29']);
  expect(list().className).not.toMatch(/overflow|max-h/);
  // On a phone the list is folded away until asked.
  expect(list()).toHaveClass('max-sm:hidden');
  fireEvent.click(showAll(/^Show All 29 Jumps$/)!);
  expect(stops()).toHaveLength(29);
  expect(list()).not.toHaveClass('max-sm:hidden');
  expect(showAll()).toBeNull();
});

it('shortens a route of six stops', () => {
  render(<StarmapPreviewDetails preview={journey(6)} />);
  expect(stops()).toHaveLength(4);
  expect(showAll(/^Show All 6 Jumps$/)).not.toHaveClass('sm:hidden');
});

it('starts a new destination with a short route again', () => {
  const { rerender } = render(<StarmapPreviewDetails preview={journey(29)} />);
  fireEvent.click(showAll()!);
  rerender(<StarmapPreviewDetails preview={journey(12)} />);
  expect(stops()).toHaveLength(4);
  expect(list()).toHaveClass('max-sm:hidden');
});

it.each([
  [1, 'Show 1 Jump'],
  [3, 'Show All 3 Jumps'],
])('folds a route of %i jumps only on a phone', (jumps, name) => {
  render(<StarmapPreviewDetails preview={journey(jumps)} />);
  expect(showAll(new RegExp(`^${name}$`))).toHaveClass('sm:hidden');
  expect(list()).toHaveClass('max-sm:hidden');
});

it('folds the planet away on a phone until asked', () => {
  show('galatea', 3025);
  const toggle = screen.getByRole('button', { name: 'Planet' });
  const facts = screen.getByText('Gravity').closest('dl')!.parentElement!;
  expect(toggle).toHaveClass('sm:hidden');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(facts).toHaveClass('max-sm:hidden');
  const arrow = () => toggle.querySelector('svg')?.innerHTML;
  const closed = arrow();
  expect(closed).toBeTruthy();
  fireEvent.click(toggle);
  expect(arrow()).not.toBe(closed);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(facts).not.toHaveClass('max-sm:hidden');
});

it('shows five stops at once', () => {
  render(<StarmapPreviewDetails preview={journey(5)} />);
  expect(stops()).toHaveLength(5);
  expect(showAll()).toHaveClass('sm:hidden');
});

/** Galatea has 400 million, Aalzorg nobody, Appian no count before 3130. */
it.each([
  ['galatea', '400 million'],
  ['aalzorg', 'None'],
  ['appian', 'Not Recorded'],
])('says how many people live in %s: %s', (systemId, people) => {
  show(systemId, 3050);
  expect(textOf('People')).toBe(people);
});

/** The owner before departure may not be the owner on arrival. */
it('calls the owner of a destination the current one', () => {
  show('galatea', 3025);
  expect(textOf('Current Faction')).toBe('Lyran Commonwealth');
  expect(screen.queryByText('Faction', { selector: 'dt' })).toBeNull();
});

it('calls the owner of the system the company is in its faction', () => {
  show('galatea', 3025, true);
  expect(textOf('Faction')).toBe('Lyran Commonwealth');
});

/** 670,000 live on Simpson Desert itself, 232 million on Keats's Harvest. */
it('counts the people of the whole system', () => {
  show('simpson-desert', 3025);
  expect(textOf('People')).toBe('250 million');
});
