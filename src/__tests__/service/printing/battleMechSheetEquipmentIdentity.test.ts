/**
 * BattleMech sheet rows come from the mount's catalog identity, not its name.
 *
 * The editor preview hands the sheet each mount's instance id. Before the
 * mount's catalog id travelled with it, the extractor guessed weapon figures
 * from the display name: an Enhanced PPC printed as a PPC, a Primitive
 * Prototype PPC lost its extra heat and artillery such as the Sniper vanished.
 * The catalog weapon entry owns heat, damage and ranges.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import fs from 'fs';
import path from 'path';

import type { IRecordSheetEquipment } from '@/types/printing';

import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  formatMissileDamage,
  getDamageCode,
} from '@/services/printing/recordsheet/equipmentUtils';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { type UnitState } from '@/stores/unitState';
import { EquipmentCategory, WeaponCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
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
