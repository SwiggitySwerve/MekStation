/**
 * The fields MegaMekLab 62bf19360382 fills on a capital sheet (PrintEntity,
 * PrintDropship, InventoryWriter), from the committed capital catalog.
 */
import fs from 'fs';
import path from 'path';

import { extractCapitalData } from '@/services/printing/recordsheet/dataExtractors.capital';
import { bindCapital } from '@/services/printing/svgRecordSheetRenderer/capital/bindings';
import {
  capitalInventory,
  inventoryPage,
} from '@/services/printing/svgRecordSheetRenderer/capital/inventory';
import { UnitContract } from '@/types/contracts';

import { initializeEquipment } from './catalogRecordSheets.helpers';

beforeAll(initializeEquipment);
const root = 'public/data/units/capital';
const index: { id: string; path: string }[] = JSON.parse(
  fs.readFileSync(`${root}/index.json`, 'utf8'),
).units;
const source = (id: string) =>
  UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(root, index.find((e) => e.id === id)!.path),
        'utf8',
      ),
    ),
  );
const load = (id: string) => extractCapitalData(source(id));
const rows = (id: string) =>
  load(id).sheet.standardBays.map((bay) => [
    bay.location,
    bay.heat,
    bay.items.map((item) => item.text).join(' '),
  ]);

test('header, armor thresholds and crew lines read as the printer writes them', () => {
  const union = bindCapital(load('union-2708'));
  expect(union.texts).toMatchObject({
    title: 'SPHEROID DROPSHIP RECORD SHEET',
    tonnage: '3,600',
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    // The record names no role, so neither label nor value is printed.
    role: '',
    labelRole: '',
    lblBattleArmor: 'BattleArmor:',
    textArmor_NOS: '18 ( 180 )',
    textArmor_AFT: '11 ( 104 )',
    // A printed ship has no assigned crew: no skill is invented.
    gunnerySkill0: '',
    pilotingSkill0: '',
  });
  expect(bindCapital(load('achilles-2582')).texts.title).toBe(
    'AERODYNE DROPSHIP RECORD SHEET',
  );
  const clan = bindCapital(load('comitatus-jumpship-2995'));
  expect(clan.texts).toMatchObject({ role: 'None', labelRole: 'Role:' });
  expect(clan.texts.lblBattleArmor).toBe('Elementals:');
  expect(clan.pips.find((p) => p.groupId === 'dcPips')?.count).toBe(4);

  const raw = source('union-2708');
  const mixed = bindCapital(
    extractCapitalData(UnitContract.parse({ ...raw, techBase: 'MIXED' })),
  );
  expect(mixed.texts.techBase).toBe('Mixed');
});

test('DropShip bays combine identical opposite sides and keep rear bays apart', () => {
  expect(rows('union-2708')).toEqual([
    ['NOS', 10, '1 PPC'],
    ['NOS', 2, '2 AC/5 (20 rounds)'],
    ['NOS', 12, '2 LRM 20 (24 rounds)'],
    ['NOS', 6, '2 Medium Laser'],
    ['FLS/FRS', 10, '1 PPC'],
    ['FLS/FRS', 2, '2 AC/5 (40 rounds)'],
    ['FLS/FRS', 12, '2 LRM 20 (24 rounds)'],
    ['FLS/FRS', 14, '1 Large Laser, 2 Medium Laser'],
    ['ALS/ARS', 14, '1 Large Laser, 2 Medium Laser'],
    ['AFT', 14, '1 Large Laser, 2 Medium Laser'],
  ]);
  const aerodyne = rows('achilles-2582');
  expect(aerodyne).toContainEqual(['LW/RW', 10, '1 PPC']);
  expect(aerodyne).toContainEqual(['LW/RW', 10, '1 PPC (R)']);
  expect(aerodyne).toContainEqual([
    'LW/RW',
    14,
    '1 Large Laser (R), 2 Medium Laser',
  ]);
});

test('capital bays print their attack values by range, AR10 bays a table', () => {
  const ship = load('stefan-amaris-battleship').sheet;
  expect(ship.capitalBays[0]).toMatchObject({
    location: 'NOS',
    heat: 675,
    values: ['45', '45', '45', '45'],
    items: [{ text: '3 Naval PPC (Heavy)' }],
  });
  expect(ship.capitalBays[1]).toMatchObject({
    location: 'FLS/FRS',
    values: ['60', '60', '60', '—'],
  });
  expect(ship.capitalBays[3]!.items[0]!.text).toBe(
    '2 Capital Missile Launcher (Killer Whale) (20 missiles)',
  );
  expect(ship.ar10).toBe(false);
  // Three Gauss Rifles of 15 each, at capital and then standard scale.
  expect(ship.standardBays[0]!.values).toEqual([
    '5 (45)',
    '5 (45)',
    '5 (45)',
    '—',
  ]);

  const station = load('m-9-sds-battle-station-pavise');
  const ar10 = station.sheet.capitalBays.find((bay) => bay.values[0] === '*')!;
  expect(ar10.items[0]!.text).toContain('100 AR10 Killer Whale');
  const lines = capitalInventory(station).map((line) => line.text);
  expect(lines).toEqual(
    expect.arrayContaining(['AR10 Munitions', 'Killer Whale', 'Barracuda']),
  );
});

test('cargo, grav decks, fuel and features follow the inventory blocks', () => {
  const ship = load('comitatus-jumpship-2995');
  // Quarters and collars take bay numbers 3 to 8 and are not listed.
  expect(ship.sheet.cargo).toEqual([
    'Bay 1: Battle Armor (25) (1 Door)',
    'Bay 2: Small Craft (5) (1 Door)',
    'Bay 9: Cargo (737) (0 Doors)',
  ]);
  expect(ship.sheet.footnotes).toEqual(['* w/Artemis IV']);
  const text = capitalInventory(ship).map((line) => line.text);
  expect(text).toEqual(
    expect.arrayContaining([
      'Grav Deck #1: 95-meters',
      'Fuel Points: 1,150',
      'Features Mobile Hyperpulse Generators (Mobile HPG)',
    ]),
  );
  // AMS bins sit with their weapon, not among the features.
  const amsRows = ship.sheet.standardBays
    .flatMap((bay) => bay.items)
    .filter((item) => item.text.startsWith('2 Anti-Missile System'));
  expect(amsRows[0]!.text).toMatch(/\(\d+ rounds\)$/);
  expect(
    index.flatMap((e) =>
      load(e.id).sheet.features.filter((f) => / rounds /.test(f.text)),
    ),
  ).toEqual([]);

  const raw = source('crucible-station');
  const fitted = extractCapitalData(
    UnitContract.parse({
      ...raw,
      hasLFBattery: true,
      transporters: [
        'infantrybay:9.0:1:3:Foot:-1:0',
        'battlearmorbay:2.0:1:3::-1:2',
        'artsasfbay:6.0:2:-1::-1:0',
      ],
      equipment: [{ id: 'mash-equipment:size:10.0', location: 'HULL' }],
    }),
  );
  // A repeated bay number moves to the lowest unused one.
  expect(fitted.sheet.cargo).toEqual([
    'Bay 1: Battle Armor (10) (1 Door)',
    'Bay 2: ARTS Fighter (6) (2 Doors)',
    'Bay 3: Infantry (Foot) (9) (1 Door)',
  ]);
  expect(capitalInventory(fitted).map((line) => line.text)).toContain(
    'Features LF Battery, MASH Equipment (10 theaters)',
  );
});

test('every source mount of every capital ship is on exactly one row, and bay heat adds to arc heat', () => {
  const locations: Record<string, string> = {
    Nose: 'NOS',
    FL: 'FLS',
    FR: 'FRS',
    AL: 'ALS',
    AR: 'ARS',
    LBS: 'LBS',
    RBS: 'RBS',
    Aft: 'AFT',
  };
  const wrong: unknown[] = [];
  for (const entry of index) {
    const data = load(entry.id);
    const printed = capitalInventory(data)
      .flatMap((line) => line.sources ?? [])
      .sort((a, b) => a - b);
    const mounts = source(entry.id).equipment ?? [];
    if (JSON.stringify(printed) !== JSON.stringify(mounts.map((_, i) => i)))
      wrong.push({ id: entry.id, mounts: mounts.length, printed });
    // An aerodyne hull prints both wing arcs of a side as one location.
    if (data.motionType === 'AERODYNE' && data.shipType === 'DropShip')
      continue;
    const bays = [...data.sheet.capitalBays, ...data.sheet.standardBays];
    for (const { arc, heat } of data.heatByArc) {
      const own = bays.filter((bay) =>
        bay.location.split('/').includes(locations[arc]!),
      );
      if (heat === undefined || own.some((bay) => bay.heat === undefined))
        continue;
      const sum = own.reduce((total, bay) => total + bay.heat!, 0);
      if (sum !== heat) wrong.push({ id: entry.id, arc, heat, sum });
    }
  }
  expect(wrong).toEqual([]);
});

test('a page break keeps a bay whole and repeats the column headings', () => {
  const lines = capitalInventory(load('stefan-amaris-battleship'));
  let next = 0;
  const pages = [];
  while (next < lines.length) {
    const page = inventoryPage(lines, next, 12);
    expect(page.next).toBeGreaterThan(next);
    pages.push(page.rows);
    next = page.next;
  }
  for (const page of pages) {
    expect(page.length).toBeLessThanOrEqual(12);
    expect(page[0]!.cont).toBeFalsy();
    expect(page.at(-1)!.head).toBeFalsy();
    if (page.some((line) => line.table && line.columns))
      expect(page.map((line) => line.text)).toContain('Bay');
  }
  const names = (all: typeof lines) =>
    all.filter((line) => line.sources).map((line) => line.text);
  expect(names(pages.flat())).toEqual(names(lines));
});
