import { TechBase } from '@/types/enums/TechBase';

import {
  equipmentRowName,
  troopLabel,
  troopTwinLabels,
} from '../equipmentTechSide';

describe('troop labels', () => {
  it('names the troops only for an item no other unit carries', () => {
    expect(troopLabel({ allowedUnitTypes: ['Battle Armor'] })).toBe(
      'Battle Armor',
    );
    expect(troopLabel({ allowedUnitTypes: ['Infantry'] })).toBe('Infantry');
    expect(troopLabel({ allowedUnitTypes: ['ProtoMech'] })).toBeUndefined();
    expect(
      troopLabel({ allowedUnitTypes: ['Battle Armor', 'Vehicle'] }),
    ).toBeUndefined();
    expect(troopLabel({})).toBeUndefined();
  });

  it('labels a row only beside an item of the same name for other units', () => {
    const troops = ['Battle Armor'];
    expect([
      ...troopTwinLabels([
        { id: 'balrm2os', name: 'LRM 2 (OS)', allowedUnitTypes: troops },
        { id: 'cllrm2os-registry', name: 'LRM 2 (OS)' },
        { id: 'basrm1', name: 'SRM 1', allowedUnitTypes: troops },
        { id: 'isbasrm1', name: 'SRM 1', allowedUnitTypes: troops },
      ]),
    ]).toEqual([['balrm2os', 'Battle Armor']]);
  });

  it('adds the technology and the troops to a row name', () => {
    const clan = { techBase: TechBase.CLAN };
    expect(equipmentRowName('SRM 1', undefined)).toBe('SRM 1');
    expect(equipmentRowName('SRM 1', clan, 'Battle Armor')).toBe(
      'SRM 1, Clan, Battle Armor',
    );
  });
});
