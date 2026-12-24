import { cleanup, render, screen, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { gunRows } from '@/pages-modules/units/LookUpUnitPage';
import DetailPage from '@/pages/compendium/units/[id]';

const mockRouter = { query: {} as Record<string, string>, isReady: true };
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/components/compendium', () => ({
  CompendiumLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

async function showUnit(family: string, fixture: string) {
  const unit = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  mockRouter.query = { family, id: unit.id };
  global.fetch = jest
    .fn()
    .mockResolvedValue({ json: async () => ({ success: true, data: unit }) });
  const view = render(<DetailPage />);
  await screen.findByText(unit.unitType);
  return view;
}

function expectStat(label: string, value: string, scope = document.body) {
  expect(
    within(within(scope).getByText(label).parentElement!).getByText(value),
  ).toBeVisible();
}

/**
 * What a reader gets from the page, in page order: each run of text, and the
 * labels, titles and link targets that carry data without being text. Tags,
 * classes and drawings are left out, so a change of style is not a change here.
 */
function readerContent(container: HTMLElement): string {
  const page = container.cloneNode(true) as HTMLElement;
  page.normalize();
  const lines: string[] = [];
  const walker = document.createTreeWalker(
    page,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Element) {
      for (const name of ['aria-label', 'title', 'alt', 'href']) {
        const value = node.getAttribute(name);
        if (value) lines.push(`${name}=${value}`);
      }
    } else {
      const text = node.textContent?.replace(/\s+/g, ' ').trim();
      if (text) lines.push(text);
    }
  }
  return lines.join('\n');
}

const cases = [
  {
    family: 'aerospace',
    fixture:
      "scripts/__tests__/fixtures/unit-index/aerospace/Tomahawk 'C'.json",
    total: '211 pts',
    movement: [
      ['Safe Thrust', '8'],
      ['Max Thrust', '12'],
    ],
    armor: [
      ['NOSE', '72'],
      ['LEFT WING', '52'],
      ['RIGHT WING', '52'],
      ['AFT', '35'],
    ],
  },
  {
    family: 'vehicles',
    fixture:
      'scripts/__tests__/fixtures/unit-index/vehicles/Demolisher II Heavy Tank.json',
    total: '259 pts',
    movement: [
      ['Cruise MP', '3'],
      ['Flank MP', '5'],
      ['Jump MP', '0'],
    ],
    armor: [
      ['FRONT', '60'],
      ['RIGHT', '50'],
      ['LEFT', '50'],
      ['REAR', '40'],
      ['TURRET', '59'],
    ],
  },
  {
    family: 'capital',
    fixture:
      'packages/engine/src/types/contracts/__tests__/fixtures/dropship-union-3070.json',
    total: '660 pts',
    movement: [
      ['Safe Thrust', '3'],
      ['Max Thrust', '5'],
    ],
    armor: [
      ['NOSE', '180'],
      ['RIGHT SIDE', '180'],
      ['LEFT SIDE', '180'],
      ['AFT', '120'],
    ],
  },
];

it.each(cases)(
  'shows the real $family total armor',
  async ({ family, fixture, total }) => {
    await showUnit(family, fixture);
    expectStat('Total Armor', total);
  },
);

it.each(cases)(
  'shows the real $family movement',
  async ({ family, fixture, movement }) => {
    await showUnit(family, fixture);
    for (const [label, value] of movement) expectStat(label, value);
    expect(screen.queryByText('Walk MP')).not.toBeInTheDocument();
    expect(screen.queryByText('Run MP')).not.toBeInTheDocument();
  },
);

it.each(cases)(
  'shows each real $family armor allocation',
  async ({ family, fixture, armor }) => {
    await showUnit(family, fixture);
    const heading = screen.getByRole('heading', { name: 'Armor Allocation' });
    expect(heading).toBeVisible();
    const allocation = heading.parentElement!.parentElement!;
    for (const [label, value] of armor) expectStat(label, value, allocation);
  },
);

it.each([
  // Ruling item 3; pinned Tomahawk C.mtf:38 specifies Clan Double sinks.
  [
    'tomahawk-c',
    '9bbed54baa4692f812bd95a6d0064265ad44c2621a3996330d3e8feecab6242c',
  ],
  // Ruling item 3; pinned Battle Tripod R_H3L-2X.mtf:48 specifies Ferro-Lamellor armor.
  [
    'battle-tripod-r-h3l-2x',
    '8d4e4e6ab1fe8f1a42d02eb6929b8b813520a17935999ea3ce36349f44ca5ff5',
  ],
  // Ruling item 3; pinned Archer ARC-6W.mtf:32-36 fixes the quirk order.
  [
    'archer-arc-6w',
    'a6b9d691a3cc1c0f9311725064903508bdeffacfa5e3e9b3bd89ad37c05844f8',
  ],
  [
    'dervish-dv-1s',
    '5bc97db3ad614a8ca5dbc1bbb36ed3e67e6a2c7873e3b3cef032a1796a73f987',
  ],
  // Ruling item 3; pinned Kintaro KTO-21.mtf:56-61 lists five weapons; C3i remains in slots :130-131.
  [
    'kintaro-kto-21',
    'b752fbd40f37850e571cf354a2021f6f3604026df6eb61fa37d0349c6201a47a',
  ],
  // Ruling item 3; pinned Zeus X ZEU-X4.mtf:32-33,59-63 fixes quirk and mount order.
  [
    'zeus-x-zeu-x4',
    '89272e636bc56c4fc0b0456d6c76b62879b0eea0bb3cf8a8bd1d6f568ee072e8',
  ],
])('shows every shipped detail of %s in order', async (id, hash) => {
  const rows = JSON.parse(
    fs.readFileSync('public/data/units/battlemechs/index.json', 'utf8'),
  ).units as { id: string; path: string }[];
  const mech = rows.find((row) => row.id === id)!;
  const view = await showUnit(
    'battlemechs',
    path.join('public/data/units/battlemechs', mech.path),
  );
  // A hash of everything the reader sees; the ids above cite the source files
  // that settle the values.
  expect(
    createHash('sha256').update(readerContent(view.container)).digest('hex'),
  ).toBe(hash);
});

it('shows capital structural integrity', async () => {
  await showUnit('capital', cases[2].fixture);
  expectStat('SI', '11');
  expect(screen.queryByText('Jump MP')).not.toBeInTheDocument();
});

it.each([
  [
    'battlearmor',
    'public/data/units/battlearmor/elemental-standard-sqd5.json',
    '3',
  ],
  ['infantry', 'public/data/units/infantry/foot-rifle-platoon.json', '0'],
])('shows only supplied %s movement', async (family, fixture, jump) => {
  await showUnit(family, fixture);
  expectStat('Ground MP', '1');
  expectStat('Jump MP', jump);
  expectStat('UMU MP', '0');
  expect(screen.queryByText('Walk MP')).not.toBeInTheDocument();
  expect(screen.queryByText('Run MP')).not.toBeInTheDocument();
});

it.each(['battlearmor', 'infantry', 'capital'])(
  'shows unavailable movement for a sparse %s definition',
  async (family) => {
    mockRouter.query = { family, id: 'sparse' };
    global.fetch = jest.fn().mockResolvedValue({
      json: async () => ({
        success: true,
        data: { id: 'sparse', name: 'Sparse unit', tonnage: 1 },
      }),
    });
    render(<DetailPage />);
    expect(await screen.findByText('Not Yet Available')).toBeVisible();
    for (const label of ['Walk MP', 'Run MP', 'Jump MP']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  },
);

const EMPLACEMENTS = 'public/data/units/gunemplacements/';

/** The labels and values of one card, in order. */
function cardRows(title: string): string[] {
  const card = screen.getByRole('heading', { name: title }).parentElement!;
  return Array.from(card.querySelectorAll('.justify-between'), (row) =>
    Array.from(row.children, (cell) => cell.textContent).join(' '),
  );
}

it('shows the guns of an emplacement and nothing it does not have', async () => {
  const file = 'Calliope Turret (2800) (IS Level 3).json';
  mockRouter.query = { family: 'gunemplacements', id: 'x' };
  const unit = JSON.parse(fs.readFileSync(EMPLACEMENTS + file, 'utf8'));
  global.fetch = jest
    .fn()
    .mockResolvedValue({ json: async () => ({ success: true, data: unit }) });
  render(<DetailPage />);
  expect(await screen.findByText('Gun Emplacement')).toBeVisible();
  expect(cardRows('Emplacement')).toEqual([
    'Turret One, turns all round',
    'Year 2800',
    'Era Early Succession Wars',
    'Rules Level Advanced',
  ]);
  expect(cardRows('Weapons')).toEqual([
    'Large Laser ×2',
    'Medium Laser ×2',
    'LRM 5 ×2',
  ]);
  expect(cardRows('Ammunition')).toEqual(['LRM 5 Ammo ×6']);
  for (const absent of [
    /customiz/i,
    /compare/i,
    /walk|run mp|movement/i,
    /armor/i,
    /tonnage/i,
    /cost/i,
    /battle value/i,
  ])
    expect(screen.queryByText(absent)).not.toBeInTheDocument();
});

it('names every mount of all emplacements without a source code', () => {
  const { units } = JSON.parse(
    fs.readFileSync(EMPLACEMENTS + 'index.json', 'utf8'),
  );
  const names = new Map<string, string>();
  for (const { path: file } of units) {
    const { equipment } = JSON.parse(
      fs.readFileSync(EMPLACEMENTS + file, 'utf8'),
    );
    for (const { name, group } of gunRows(equipment)) names.set(name, group);
  }
  expect(names.get('Rocket Launcher 3')).toBe('Weapons');
  expect(names.get('Cruise Missile/90 Ammo')).toBe('Ammunition');
  expect(
    Array.from(names.keys()).filter((name) => /^(IS|CL)[A-Z]|:/.test(name)),
  ).toEqual([]);
});

/** The page of one committed look-up unit. */
async function renderLookUp(family: string, file: string, badge: string) {
  mockRouter.query = { family, id: 'x' };
  const unit = JSON.parse(
    fs.readFileSync(`public/data/units/${family}/${file}.json`, 'utf8'),
  );
  global.fetch = jest
    .fn()
    .mockResolvedValue({ json: async () => ({ success: true, data: unit }) });
  render(<DetailPage />);
  expect((await screen.findAllByText(badge))[0]).toBeVisible();
}

it('shows what a building file states and nothing it does not', async () => {
  await renderLookUp(
    'buildings',
    'Assault Air Defense Missile Emplacement (3075) (External)',
    'Building',
  );
  expect(cardRows('Building')).toEqual([
    'Building Type Hardened',
    'Building Class Gun Emplacement',
    'Height 1',
    'Construction Factor 150',
    'Armor Points 150',
    'Year 3075',
    'Era Jihad',
    'Rules Level Advanced',
  ]);
  expect(cardRows('Weapons')).toEqual([
    'Arrow IV Launcher ×2',
    'ER Large Laser ×1',
  ]);
  expect(cardRows('Ammunition')).toEqual([
    'Arrow IV Air-Defense Arrow (ADA) Missiles Ammo ×10',
  ]);
  expect(cardRows('Power Generator')).toEqual([
    'External Power Generator (16 t) ×1',
  ]);
  expect(cardRows('Other Equipment')).toEqual(['Searchlight (Mounted) ×1']);
  for (const absent of [/customiz/i, /compare/i, /movement/i, /battle value/i])
    expect(screen.queryByText(absent)).not.toBeInTheDocument();
});

it('shows what a handheld weapon file states and nothing it does not', async () => {
  await renderLookUp('handheld', 'MML Weapon', 'Handheld Weapon');
  expect(cardRows('Handheld Weapon')).toEqual([
    'Tonnage 6.5 t',
    'Armor Points 16',
    'Year 3067',
    'Era Civil War',
    'Rules Level Experimental',
    'Source TR:Proto',
  ]);
  expect(cardRows('Weapons')).toEqual(['MML 7 ×1']);
  expect(cardRows('Ammunition')).toEqual(['MML 7 LRM Ammo (17 shots) ×1']);
  for (const absent of [/customiz/i, /compare/i, /movement/i, /battle value/i])
    expect(screen.queryByText(absent)).not.toBeInTheDocument();
});
