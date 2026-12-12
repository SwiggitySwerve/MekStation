import fs from 'fs';
import path from 'path';

import type { IEquipmentItem } from '@/types/equipment';

import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import {
  BattleArmorLocation,
  ProtoMechLocation,
} from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

type Row = NonNullable<IUnitContract['equipment']>[number];

function catalogUnit(family: string, file: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(
      fs.readFileSync(path.join('public/data/units', family, file), 'utf8'),
    ),
  );
}

function save(state: Parameters<typeof serializeCustomSmallUnitState>[0]) {
  return serializeCustomSmallUnitState(state, {
    id: 'custom-small',
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
}

/** What a library read returns: JSON bytes admitted through the contract. */
function cold(definition: IUnitContract): IUnitContract {
  return UnitContract.parse(JSON.parse(JSON.stringify(definition)));
}

function without(rows: readonly Row[], at: number): Row[] {
  return rows.filter((_, i) => i !== at);
}

describe('battle armor source rows', () => {
  const source = catalogUnit(
    'battlearmor',
    'Achileus Light Battle Armor (WoB)(Sqd4).json',
  );
  const rows = source.equipment ?? [];
  const ecm = rows.findIndex((row) => row.id === 'is-ba-ecm');

  function reopen(definition: IUnitContract) {
    return createBattleArmorStore(
      mapBattleArmorDefinitionToState(cold(definition)),
    );
  }

  it('keeps every untouched row verbatim after a removal and repeated cold saves', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(source),
    );
    const mount = store.getState().equipment[ecm];
    expect(mount.name).toBe('IS BA ECM');
    store.getState().removeEquipment(mount.id);

    const v2 = save(store.getState());
    // NONE stays NONE, raw ids and names stay, squad unitLocation stays.
    expect(v2.equipment).toEqual(without(rows, ecm));

    const v3 = save(reopen(v2).getState());
    expect(v3.equipment).toEqual(without(rows, ecm));
    const v4 = save(reopen(v3).getState());
    expect(v4.equipment).toEqual(without(rows, ecm));
  });

  it('projects only the moved fact and the new mount, keeping the rest of the record', () => {
    const store = reopen(
      save(
        createBattleArmorStore(
          mapBattleArmorDefinitionToState(source),
        ).getState(),
      ),
    );
    const stealth = rows.findIndex(
      (row) => row.id === 'is-ba-stealth-improved' && row.location === 'BODY',
    );
    store
      .getState()
      .updateEquipmentLocation(
        store.getState().equipment[stealth].id,
        BattleArmorLocation.LEFT_ARM,
      );
    store
      .getState()
      .addEquipment(
        { id: 'is-ba-ecm', name: 'IS BA ECM' } as IEquipmentItem,
        BattleArmorLocation.BODY,
      );

    const edited = save(store.getState());
    const expected = rows.map((row, i) =>
      i === stealth ? { ...row, location: 'LEFT_ARM' } : row,
    );
    expect(edited.equipment?.slice(0, rows.length)).toEqual(expected);
    expect(edited.equipment?.[rows.length]).toMatchObject({
      id: 'is-ba-ecm',
      location: 'BODY',
    });

    const again = save(reopen(edited).getState());
    expect(again.equipment).toEqual(edited.equipment);
  });
});

describe('ProtoMech source rows', () => {
  const source = catalogUnit('protomechs', 'Centaur.json');
  const rows = source.equipment ?? [];
  const srm = rows.findIndex((row) => row.id === 'clsrm2');

  function reopen(definition: IUnitContract) {
    return createProtoMechStore(
      mapProtoMechDefinitionToState(cold(definition)),
    );
  }

  it.each([0, 900])(
    'rejects a duplicate or missing row %i even if every display value matches',
    (sourceRow) => {
      const state = mapProtoMechDefinitionToState(source);
      const equipment = state.equipment.map((mount, i) =>
        i === 1 ? { ...mount, sourceRow } : mount,
      );
      expect(() => save({ ...state, equipment })).toThrow(
        /source equipment row/,
      );
    },
  );

  it('does not transfer hidden BODY placement to a replacement', () => {
    const state = mapProtoMechDefinitionToState(source);
    const at = rows.findIndex((item) => item.location === 'BODY');
    expect(at).toBeGreaterThanOrEqual(0);
    const equipment = state.equipment.map((mount, i) =>
      i === at ? { ...mount, equipmentId: 'clsrm2', name: 'CLSRM2' } : mount,
    );
    const result = save({ ...state, equipment });
    expect(result.equipment?.[at]).toMatchObject({
      id: 'clsrm2',
      location: 'TORSO',
    });
    expect(save(reopen(result).getState()).equipment).toEqual(result.equipment);
  });

  it('keeps explicit new mounts editable even after the last source mount is removed', () => {
    const store = createProtoMechStore(mapProtoMechDefinitionToState(source));
    store.getState().clearAllEquipment();
    store
      .getState()
      .addEquipment(
        { id: 'clsrm2', name: 'CLSRM2' } as IEquipmentItem,
        ProtoMechLocation.LEFT_ARM,
      );
    const edited = save(store.getState());
    expect(edited.equipment).toEqual([
      expect.objectContaining({ id: 'clsrm2', location: 'LEFT_ARM' }),
    ]);
    const again = reopen(edited);
    again
      .getState()
      .updateEquipmentLocation(
        again.getState().equipment[0].id,
        ProtoMechLocation.TORSO,
      );
    expect(save(again.getState()).equipment).toEqual([
      expect.objectContaining({ id: 'clsrm2', location: 'TORSO' }),
    ]);
  });

  it('keeps BODY rows and raw ids after a removal and repeated cold saves', () => {
    const store = createProtoMechStore(mapProtoMechDefinitionToState(source));
    store.getState().removeEquipment(store.getState().equipment[srm].id);

    const v2 = save(store.getState());
    expect(v2.equipment).toEqual(without(rows, srm));
    const v3 = save(reopen(v2).getState());
    expect(v3.equipment).toEqual(without(rows, srm));
    const v4 = save(reopen(v3).getState());
    expect(v4.equipment).toEqual(without(rows, srm));
  });

  it('moves one BODY row without rewriting its record or the others', () => {
    const store = reopen(
      save(
        createProtoMechStore(mapProtoMechDefinitionToState(source)).getState(),
      ),
    );
    const ammo = rows.findIndex((row) => row.id === 'clan-ammo-srm-2-10');
    store
      .getState()
      .updateEquipmentLocation(
        store.getState().equipment[ammo].id,
        ProtoMechLocation.LEFT_ARM,
      );
    const edited = save(store.getState());
    expect(edited.equipment).toEqual(
      rows.map((row, i) =>
        i === ammo ? { ...row, location: 'LEFT_ARM' } : row,
      ),
    );
    expect(save(reopen(edited).getState()).equipment).toEqual(edited.equipment);
  });
});
