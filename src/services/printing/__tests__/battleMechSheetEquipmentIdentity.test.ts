/**
 * BattleMech sheet rows come from the mount's catalog identity, not its name.
 *
 * The catalog weapon entry owns heat, damage and ranges. Display names
 * mislead: matched by name, an Enhanced PPC prints as a PPC, a Primitive
 * Prototype PPC loses its extra heat and artillery such as the Sniper vanishes.
 * The drawn table then carries every one of those rows under its own name.
 */
import fs from 'fs';
import path from 'path';

import type {
  IMechRecordSheetData,
  IRecordSheetEquipment,
} from '@/types/printing';

import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { resetMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  formatMissileDamage,
  getDamageCode,
} from '@/services/printing/recordsheet/equipmentUtils';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { SVGRecordSheetRenderer } from '@/services/printing/svgRecordSheetRenderer';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { EquipmentCategory, WeaponCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { type UnitState } from '@/unit-editor/unitState';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { initializeEquipment } from './catalogRecordSheets.helpers';

beforeAll(initializeEquipment);

const loader = new UnitLoaderService();
const service = new RecordSheetService();

function openCatalogMech(file: string): UnitState {
  const raw: unknown = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlemechs', file),
      'utf8',
    ),
  );
  return loader.mapToUnitState(parseUnit(raw as never), true);
}

function sheetRows(state: UnitState): readonly IRecordSheetEquipment[] {
  const data = service.extractData(
    buildBattleMechPreviewProjection(state).unitConfig,
  );
  if (data.unitType !== 'mech') throw new Error('Expected a BattleMech sheet');
  return data.equipment;
}

/** Catalog figures for every weapon mount, keyed by the mount instance. */
function expectedWeaponRows(state: UnitState) {
  const weapons = getEquipmentLookupService().getAllWeapons();
  return state.equipment.flatMap((mount) => {
    if (mount.category === EquipmentCategory.AMMUNITION) return [];
    const weapon = weapons.find((w) => w.id === mount.equipmentId);
    if (!weapon) return [];
    return [
      {
        id: mount.instanceId,
        name: mount.name,
        heat: weapon.heat,
        damage:
          weapon.category === WeaponCategory.MISSILE
            ? formatMissileDamage(mount.name, weapon.damage)
            : String(weapon.damage),
        damageCode: getDamageCode(weapon.category),
        short: weapon.ranges?.short ?? '-',
        medium: weapon.ranges?.medium ?? '-',
        long: weapon.ranges?.long ?? '-',
      },
    ];
  });
}

function printedWeaponRows(
  state: UnitState,
  rows: readonly IRecordSheetEquipment[],
) {
  return expectedWeaponRows(state).map(({ id }) => {
    const row = rows.find((entry) => entry.id === id);
    return row
      ? {
          id,
          name: row.name,
          heat: row.heat,
          damage: row.damage,
          damageCode: row.damageCode,
          short: row.short,
          medium: row.medium,
          long: row.long,
        }
      : { id, missing: true };
  });
}

const cases = [
  ['3-succession-wars/experimental/Devastator DVS-2-EC.json', 'Enhanced PPC'],
  ['1-age-of-war/standard/Banshee BNC-1E.json', 'Primitive Prototype PPC'],
  ['1-age-of-war/experimental/Helepolis HEP-1H.json', 'Sniper'],
] as const;

describe('BattleMech sheet equipment identity', () => {
  it.each(cases)(
    '%s prints every weapon mount from its catalog entry (%s)',
    (file, mountName) => {
      const state = openCatalogMech(file);
      expect(state.equipment.some((mount) => mount.name === mountName)).toBe(
        true,
      );
      const rows = sheetRows(state);
      const expected = expectedWeaponRows(state);
      expect(expected.length).toBeGreaterThan(0);
      expect(printedWeaponRows(state, rows)).toEqual(expected);
    },
  );

  it('prints the Enhanced PPC with its own heat, damage and ranges', () => {
    const state = openCatalogMech(cases[0][0]);
    const row = sheetRows(state).find((entry) => entry.name === 'Enhanced PPC');
    expect(row).toMatchObject({
      heat: 15,
      damage: '12',
      short: 7,
      medium: 14,
      long: 23,
    });
  });

  it('resolves a source alias identity through the shared equipment owner', () => {
    const state = openCatalogMech(cases[0][0]);
    const index = state.equipment.findIndex(
      (mount) => mount.name === 'Enhanced PPC',
    );
    const mount = state.equipment[index];
    const aliased = {
      ...state,
      equipment: state.equipment.map((entry, i) =>
        i === index
          ? {
              ...entry,
              equipmentId: 'ISMediumLaser',
              name: 'Source token alias',
            }
          : entry,
      ),
    };
    const weapon = getEquipmentEntry('ISMediumLaser');
    expect(weapon?.id).toBe('medium-laser');
    const laser = getEquipmentLookupService()
      .getAllWeapons()
      .find((w) => w.id === weapon?.id);
    expect(
      sheetRows(aliased).find((row) => row.id === mount.instanceId),
    ).toMatchObject({
      heat: laser?.heat,
      damage: String(laser?.damage),
      short: laser?.ranges?.short,
      long: laser?.ranges?.long,
      isWeapon: true,
    });
  });

  it('keeps the saved design and the live editor sheet identical', () => {
    const current = openCatalogMech(cases[0][0]);
    const saved = serializeCustomUnitState(current, {
      id: 'phase5-sheet-identity',
      chassis: current.chassis,
      variant: current.model,
      era: Era.LATE_SUCCESSION_WARS,
    });
    const reopened = loader.mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(saved))),
      false,
    );
    const identity = (state: UnitState) =>
      state.equipment
        .map((mount) => `${mount.equipmentId}@${mount.location}`)
        .sort();
    expect(identity(reopened)).toEqual(identity(current));

    const withoutInstance = (state: UnitState) =>
      printedWeaponRows(state, sheetRows(state))
        .map(({ id: _id, ...row }) => JSON.stringify(row))
        .sort();
    expect(withoutInstance(reopened)).toEqual(withoutInstance(current));
    expect(printedWeaponRows(reopened, sheetRows(reopened))).toEqual(
      expectedWeaponRows(reopened),
    );
  });
});

/** The name column as drawn: each name and the length it takes on the page. */
async function drawnNames(data: IMechRecordSheetData) {
  // The inventory region of the US-size biped template.
  const template =
    '<svg xmlns="http://www.w3.org/2000/svg" width="576" height="756"><rect id="inventory" x="3" y="87.5" width="216.4" height="185.6"/></svg>';
  resetMmDataAssetService();
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    text: async () => template,
    headers: new Headers({ 'content-type': 'image/svg+xml' }),
  } as Response);
  const renderer = new SVGRecordSheetRenderer();
  await renderer.loadTemplate('/record-sheets/long-inventory.svg');
  renderer.fillTemplate(data);
  const texts = Array.from(
    new DOMParser()
      .parseFromString(renderer.getSVGString(), 'image/svg+xml')
      .querySelectorAll('#equipment-rows text'),
  );
  const header = (label: string) =>
    Number(texts.find((t) => t.textContent === label)?.getAttribute('x'));
  return {
    column: header('Loc') - header('Type'),
    names: texts
      .filter(
        (t) =>
          Number(t.getAttribute('x')) === header('Type') &&
          t.textContent !== 'Type',
      )
      .map((t) => ({
        name: t.textContent,
        length: Number(
          t.getAttribute('textLength') ?? (t.textContent?.length ?? 0) * 4,
        ),
      })),
  };
}

describe('BattleMech sheet equipment table', () => {
  beforeEach(() => {
    // jsdom measures no text; four units a letter stands in for the font.
    Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
      configurable: true,
      value(this: SVGElement) {
        return (this.textContent?.length ?? 0) * 4;
      },
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(SVGElement.prototype, 'getComputedTextLength');
  });

  it.each([
    // Far more rows than fit at full height.
    '6-dark-age/experimental/Eris ERS-3R.json',
    // Improved Heavy Large and Medium Lasers differ only past 14 letters.
    '6-dark-age/advanced/Lupus C.json',
  ])(
    'draws every row of %s under its full name, inside its column',
    async (file) => {
      const data = service.extractData(
        buildBattleMechPreviewProjection(openCatalogMech(file)).unitConfig,
      );
      if (data.unitType !== 'mech') throw new Error('Expected a mech sheet');

      const drawn = await drawnNames(data);

      expect(drawn.names.map((cell) => cell.name)).toEqual(
        data.equipment.map((row) => row.name),
      );
      for (const cell of drawn.names)
        expect(cell.length).toBeLessThanOrEqual(drawn.column);
    },
  );
});
