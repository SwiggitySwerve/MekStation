/**
 * A stock unit and a saved copy of it show the same facts, in the same cards
 * and the same order.
 */
import { cleanup, render, screen } from '@testing-library/react';
import fs from 'node:fs';

import StockPage from '@/pages/compendium/units/[id]';
import SavedPage from '@/pages/units/[id]';

let mockQuery: Record<string, string>;
jest.mock('next/router', () => ({
  useRouter: () => ({ query: mockQuery, pathname: '/' }),
}));

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

const CARDS = [
  'Movement',
  'Core Systems',
  'Heat & Armor',
  'Armor Allocation',
  'Equipment',
  'Quirks',
];

/** The text of each unit card in page order; the headings give the order. */
function unitCards(): string[] {
  return screen
    .getAllByRole('heading')
    .filter(({ textContent }) => CARDS.includes(textContent ?? ''))
    .map((heading) => {
      let card: Element = heading;
      while (card.textContent === heading.textContent && card.parentElement)
        card = card.parentElement;
      return card.textContent ?? '';
    });
}

const UNITS = 'public/data/units';
const FIXTURES = 'scripts/__tests__/fixtures/unit-index';

it.each([
  [
    'battlemechs',
    `${UNITS}/battlemechs/1-age-of-war/standard/Archer ARC-2R.json`,
    4,
  ],
  ['vehicles', `${FIXTURES}/vehicles/Demolisher II Heavy Tank.json`, 5],
  ['aerospace', `${FIXTURES}/aerospace/Tomahawk 'C'.json`, 5],
])(
  'shows a stock and a saved unit of %s alike',
  async (family, file, least) => {
    const unit = JSON.parse(fs.readFileSync(file, 'utf8'));
    mockQuery = { id: unit.id, family };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: unit }),
    });
    render(<StockPage />);
    await screen.findByText('Movement');
    const stock = unitCards();
    expect(stock.length).toBeGreaterThanOrEqual(least);
    cleanup();

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: unit.id,
        chassis: unit.chassis,
        variant: unit.model,
        tonnage: unit.tonnage,
        techBase: unit.techBase === 'CLAN' ? 'Clan' : 'Inner Sphere',
        era: unit.era,
        rulesLevel: unit.rulesLevel,
        unitType: unit.unitType,
        currentVersion: 1,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        parsedData: unit,
      }),
    });
    render(<SavedPage />);
    await screen.findByText('Unit Information');
    expect(unitCards()).toEqual(stock);
  },
);
