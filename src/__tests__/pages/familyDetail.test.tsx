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
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, data: unit }),
  });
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
      ['Nose', '72'],
      ['Left Wing', '52'],
      ['Right Wing', '52'],
      ['Aft', '35'],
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
      ['Front', '60'],
      ['Right', '50'],
      ['Left', '50'],
      ['Rear', '40'],
      ['Turret', '59'],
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
      ['Nose', '180'],
      ['Right Side', '180'],
      ['Left Side', '180'],
      ['Aft', '120'],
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
    '98d8177dc402dfe88282eb2bf7786739eb3d26f06531a3e7c989dae218a79bf0',
  ],
  // Ruling item 3; pinned Battle Tripod R_H3L-2X.mtf:48 specifies Ferro-Lamellor armor.
  // Exposed Actuators now states its -1 to-hit for leg and swarm attacks.
  [
    'battle-tripod-r-h3l-2x',
    'a2cb2a039adb7d667c42b6a078904eb2d7f2825f9a11ddeeb849153af1f1f3e4',
  ],
  // Ruling item 3; pinned Archer ARC-6W.mtf:32-36 fixes the quirk order.
  [
    'archer-arc-6w',
    '0648801040551d0fdfe2d373ff1e8b459da38a4bc8358cbd94721e60e02858e4',
  ],
  [
    'dervish-dv-1s',
    '17d6ebf4ff4e67147423a4278fdd921169d5c071480f30b4594296000d2363d1',
  ],
  // Ruling item 3; pinned Kintaro KTO-21.mtf:56-61 lists five weapons; C3i remains in slots :130-131.
  // The launcher carries its catalog name, iNARC Launcher.
  [
    'kintaro-kto-21',
    'f52e6d7a6425ca86401c17468481adb336294af5148dacdd719baca046aa0418',
  ],
  // Ruling item 3; pinned Zeus X ZEU-X4.mtf:32-33,59-63 fixes quirk and mount order.
  // The pulse laser carries its catalog name, Medium X-Pulse Laser.
  [
    'zeus-x-zeu-x4',
    '125dcffc0ba0cab1b0deb506c1b601cc5b818c853db3dffdec94c9bbcafe0890',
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
      ok: true,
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
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, data: unit }),
  });
  render(<DetailPage />);
  expect(await screen.findByText('Gun Emplacement')).toBeVisible();
  expect(cardRows('Emplacement')).toEqual([
    'Turret One, turns all round',
    'Year 2800',
    'Era Early Succession Wars',
    'Rules Level Advanced',
    // lookUpUnitBV.ts: (2 x 123 + 2 x 46 + 2 x 45 + 6 x 6 ammunition) x 0.44
    'Battle Value 204',
  ]);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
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
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, data: unit }),
  });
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
    'Battle Value Unavailable',
  ]);
  // The catalog has no such ammunition, so no part of the sum is shown.
  expect(screen.getByRole('status')).toHaveTextContent(
    'No Battle Value is worked out, because these have no known value: Arrow IV Air-Defense Arrow (ADA) Missiles Ammo.',
  );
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
  for (const absent of [/customiz/i, /compare/i, /movement/i])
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
    // 16 armour x 2 + MML 7 (67) + one ton of its ammunition (8)
    'Battle Value 107',
  ]);
  expect(cardRows('Weapons')).toEqual(['MML 7 ×1']);
  expect(cardRows('Ammunition')).toEqual(['MML 7 LRM Ammo (17 shots) ×1']);
  for (const absent of [/customiz/i, /compare/i, /movement/i])
    expect(screen.queryByText(absent)).not.toBeInTheDocument();
});

it('shows the era of the year, not the label stored in the file', async () => {
  const file = 'public/data/units/battlearmor/elemental-standard-sqd5.json';
  const unit = JSON.parse(fs.readFileSync(file, 'utf8'));
  mockRouter.query = { family: 'battlearmor', id: unit.id };
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      data: { ...unit, year: 3075, era: 'CIVIL_WAR' },
    }),
  });
  render(<DetailPage />);
  expect(await screen.findByText('Era: Jihad')).toBeInTheDocument();
});
