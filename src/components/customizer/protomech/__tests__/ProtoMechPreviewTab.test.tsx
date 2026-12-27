/**
 * The source-less protomech builder: dispatch and extraction smoke test.
 * recordSheetFigures holds the provider regression that mounts the Preview tab.
 */

import React from 'react';

import {
  dispatchTargetFromUnit,
  getRecordSheetDispatchKind,
} from '@/services/printing/recordsheet/dispatchTarget';
import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { createNewProtoMechStore } from '@/stores/useProtoMechStore';

import { buildProtoMechUnitObject } from '../buildProtoMechUnitObject';

function makeProtoMechStore() {
  return createNewProtoMechStore({ chassis: 'Test Proto', tonnage: 5 });
}

describe('buildProtoMechUnitObject — record-sheet dispatch wiring', () => {
  it('builds an object that dispatches to the protomech kind', () => {
    const store = makeProtoMechStore();
    const s = store.getState();
    const unitObject = buildProtoMechUnitObject({
      id: s.id,
      name: s.name,
      chassis: s.chassis,
      model: s.model,
      tonnage: s.tonnage,
      techBase: s.techBase,
      rulesLevel: s.rulesLevel,
      year: s.year,
      pointSize: s.pointSize,
      armorByLocation: s.armorByLocation,
      mainGunWeaponId: s.mainGunWeaponId,
      walkMP: s.walkMP,
      jumpMP: s.jumpMP,
      glidingWings: s.glidingWings,
    });

    expect(getRecordSheetDispatchKind(unitObject)).toBe('protomech');
    expect(dispatchTargetFromUnit(unitObject).kind).toBe('protomech');
    expect(() => getRecordSheetService().extractData(unitObject)).not.toThrow();
  });
});
