/** @spec openspec/specs/record-sheet-export/spec.md */
import fs from 'node:fs';
import path from 'node:path';

import { quickSheetItemDetail } from '@/components/customizer/preview/quickSheetFacts';
import { buildProtoMechUnitObject } from '@/components/customizer/protomech/buildProtoMechUnitObject';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { UnitContract } from '@/types/contracts';
import { ProtoMechRecordSheetDataSchema } from '@/types/printing/RecordSheetSchemas';
import { Era } from '@/types/temporal/Era';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { initializeEquipment } from './catalogRecordSheets.helpers';

beforeAll(initializeEquipment);
const service = new RecordSheetService();
const centaur = UnitContract.parse(
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/protomechs/Centaur.json'),
      'utf8',
    ),
  ),
);

function inventory(source: ReturnType<typeof mapProtoMechDefinitionToState>) {
  const sheet = service.extractData(
    buildProtoMechUnitObject({ ...source, source }),
  );
  return ProtoMechRecordSheetDataSchema.parse(sheet).equipment;
}

it('uses the named variable-weight system on the sheet and keeps the original Basilisk mount', () => {
  // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:9442-9446.
  const definition = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          'public/data/units/protomechs/Basilisk ProtoMech (Quad).json',
        ),
        'utf8',
      ),
    ),
  );
  const state = mapProtoMechDefinitionToState(definition);
  const index = state.equipment.findIndex(
    (item) => item.equipmentId === 'ProtoQuadMeleeSystem',
  );
  expect(index).toBeGreaterThanOrEqual(0);
  expect(inventory(state)[index].name).toBe('ProtoMech Quad Melee System');
  expect(state.equipment[index].name).toBe('ProtoQuadMeleeSystem');
  state.equipment[index] = { ...state.equipment[index], name: 'Custom system' };
  expect(inventory(state)[index].name).toBe('Custom system');
});

// MegaMek 48fcb2f64, BLKProtoMekFile.java:198-231. A count is per mount.
it('keeps Centaur ammunition through a catalog load and a cold library reopen', () => {
  const source = mapProtoMechDefinitionToState(centaur);
  const saved = serializeCustomSmallUnitState(source, {
    id: 'custom-centaur',
    chassis: source.chassis,
    variant: source.model,
    era: Era.DARK_AGE,
  });
  const restored = mapProtoMechDefinitionToState(
    UnitContract.parse(JSON.parse(JSON.stringify(saved))),
  );
  for (const state of [source, restored]) {
    const ammo = inventory(state).filter((item) => item.isAmmo);
    expect(ammo.map((item) => item.ammoCount)).toEqual([10, 8]);
    expect(ammo.map(quickSheetItemDetail)).toEqual(['10 shots', '8 shots']);
  }
});

it.each([
  [0, '0 shots'],
  [1, '1 shot'],
  [6, '6 shots'],
  [undefined, ''],
] as const)(
  'uses the current shot count %s, even with the original source retained',
  (shots, expected) => {
    const source = mapProtoMechDefinitionToState(centaur);
    const mount = source.equipment[2];
    expect(mount.blkSource?.shots).toBe(10);
    const entry =
      'Clan Ammo SRM-2' + (shots === undefined ? '' : ' (' + shots + ')');
    source.equipment[2] = { ...mount, equipmentId: entry, name: entry };
    const printed = inventory(source)[2];
    expect(printed.isAmmo).toBe(true);
    expect(printed.ammoCount).toBe(shots);
    expect(quickSheetItemDetail(printed)).toBe(expected);
  },
);
