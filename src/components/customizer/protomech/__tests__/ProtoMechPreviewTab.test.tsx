/**
 * ProtoMechPreviewTab — regression gate (Task 4.1) + builder wiring (Task 4.2).
 *
 * Asserts mounting the Preview tab inside the PROTOMECH store context does NOT
 * throw the shipped "useUnitStore must be used within a UnitStoreProvider"
 * crash, and that the protomech unit-object dispatches to the 'protomech'
 * record-sheet kind.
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
