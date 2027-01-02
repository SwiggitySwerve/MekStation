import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import MiniatureWorkshopPage, {
  getStaticProps,
} from '@/pages/gameplay/miniatures';

const load = jest.fn(async (_id: string) => []);
jest.mock('@/components/gameplay/miniatureWorkshop/stockLoadout', () => ({
  ...jest.requireActual('@/components/gameplay/miniatureWorkshop/stockLoadout'),
  loadStockMounts: (id: string) => load(id),
}));

const variant = () => screen.getByRole('combobox', { name: 'Stock variant' });
const lastLoad = () => load.mock.calls.at(-1)?.[0];

beforeEach(() => load.mockClear());

// @spec docs/miniature-weapon-mounts.md
it('keeps a precise catalog query and labels its one result separately from stock variants', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const catalog = await screen.findByRole('region', {
    name: 'Miniature Catalog',
  });
  const query = within(catalog).getByRole('searchbox');
  await act(async () =>
    fireEvent.change(query, { target: { value: 'peacekeeper-pkp-1a' } }),
  );
  expect(query).toHaveValue('peacekeeper-pkp-1a');
  expect(within(catalog).getByText('Find A Miniature')).toBeVisible();
  expect(query).toHaveAccessibleName('Find A Miniature');
  expect(variant()).toHaveValue('peacekeeper-pkp-1a');
  expect(
    within(variant()).getByRole('option', { selected: true }),
  ).toHaveTextContent(/^PKP-1A$/);
  expect(
    within(variant()).getByRole('option', { selected: true }),
  ).toHaveAccessibleName('Peacekeeper PKP-1A');
  expect(
    within(catalog).getByRole('heading', { name: 'Choose Model' }),
  ).toBeVisible();
  expect(within(catalog).getByText('1 result')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Paint' })).toHaveAttribute(
    'href',
    '#' + screen.getByRole('group', { name: 'Appearance' }).id,
  );
});

it('selects the exact stock design a search names and loads only that unit', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const query = await screen.findByRole('searchbox', {
    name: 'Find A Miniature',
  });
  await act(async () => undefined);
  const atlas = props.entries.find((entry) => entry.chassis === 'Atlas')!;
  expect(variant()).toHaveValue(atlas.id);
  expect(lastLoad()).toBe(atlas.id);
  await act(async () =>
    fireEvent.change(query, { target: { value: 'AS7-K' } }),
  );
  expect(variant()).toHaveValue('atlas-as7-k');
  expect(lastLoad()).toBe('atlas-as7-k');
  await act(async () =>
    fireEvent.change(query, { target: { value: 'atlas' } }),
  );
  expect(variant()).toHaveValue(atlas.id);
  expect(new Set(load.mock.calls.map(([id]) => id))).toEqual(
    new Set([atlas.id, 'atlas-as7-k']),
  );
});

it('keeps an explicit design for its body and drops it for another body', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  await screen.findByRole('searchbox', { name: 'Find A Miniature' });
  await act(async () =>
    fireEvent.change(variant(), { target: { value: 'atlas-as8-ke' } }),
  );
  expect(variant()).toHaveValue('atlas-as8-ke');
  expect(lastLoad()).toBe('atlas-as8-ke');
  const viewer = screen.getByRole('region', { name: 'Model Comparison' });
  expect(
    within(viewer).getByRole('heading', { level: 2 }).parentElement,
  ).toHaveTextContent('AS8-KE');
  const picker = screen.getByRole('region', { name: 'Miniature Catalog' });
  fireEvent.click(
    within(picker).getByRole('button', { name: /^Inspect Atlas Biped/ }),
  );
  expect(variant()).toHaveValue('atlas-as8-ke');
  await act(async () =>
    fireEvent.click(
      within(picker).getByRole('button', { name: /^Inspect Mad Cat Biped/ }),
    ),
  );
  const madCat = props.entries.find((entry) => entry.chassis === 'Mad Cat')!;
  expect(variant()).toHaveValue(madCat.id);
});

it('filters to the individually sculpted frames and keeps exact stock variant selection', async () => {
  const { props } = await getStaticProps();
  render(<MiniatureWorkshopPage {...props} />);
  const picker = within(
    screen.getByRole('region', { name: 'Miniature Catalog' }),
  );
  fireEvent.click(picker.getByText('More Filters'));
  const toggle = picker.getByRole('button', { name: 'Voxel Studies' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await act(async () => fireEvent.click(toggle));
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(picker.getByText(/1–12 of 18$/)).toBeVisible();
  const titles = () =>
    picker
      .getAllByRole('button', { name: /^Inspect / })
      .map((b) => b.getAttribute('aria-label'));
  const page1 = titles();
  await act(async () =>
    fireEvent.click(picker.getByRole('button', { name: 'Next Page' })),
  );
  const all = [...page1, ...titles()].join('|');
  for (const name of [
    'Hunchback',
    'Atlas',
    'Locust',
    'Jenner',
    'Thunderbolt',
    'King Crab',
    'Warhammer',
    'Marauder',
    'Catapult',
    'Archer',
  ])
    expect(all).toContain('Inspect ' + name + ' ');
  expect(all).not.toContain('Inspect Atlas II ');
  const query = picker.getByRole('searchbox');
  await act(async () =>
    fireEvent.change(query, { target: { value: 'MAD-3D' } }),
  );
  expect(variant()).toHaveValue('marauder-mad-3d');
  await act(async () =>
    fireEvent.change(query, { target: { value: 'Atlas II' } }),
  );
  expect(screen.getByText('No Matching Miniatures')).toBeVisible();
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' })),
  );
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(picker.getByText(/1–12 of 754$/)).toBeVisible();
});
