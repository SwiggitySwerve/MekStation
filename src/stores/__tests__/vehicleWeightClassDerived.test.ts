/**
 * ROADMAP 3.2.7: the vehicle editor store no longer holds a weight class; the
 * class is derived from (tonnage, unitType, motionType) by the one owner
 * (utils/construction/vehicle/weightClass.ts). A saved
 * `vehicleEditor.weightClass` is still written for older builds but is never
 * read back, and its presence or value never marks a save as older (A5).
 */

import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { vehicleEditorSchema } from '@/types/unit/VehicleSerialization';
import { selectVehicleWeightClass } from '@/unit-editor/vehicleSelectors';
import {
  createDefaultVehicleState,
  type CreateVehicleOptions,
  type VehicleState,
} from '@/unit-editor/vehicleState';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { createNewVehicleStore } from '../useVehicleStore';
import {
  clearAllVehicleStores,
  hydrateOrCreateVehicle,
} from '../vehicleStoreRegistry';

const ID = '70000000-0000-4000-8000-000000000329';
const identity = {
  id: 'custom-wc',
  chassis: 'Test',
  variant: 'WC',
  era: Era.CLAN_INVASION,
};
const options = (extra: Partial<CreateVehicleOptions> = {}) => ({
  id: ID,
  name: 'Test WC',
  tonnage: 80,
  techBase: TechBase.INNER_SPHERE,
  ...extra,
});
const savedClass = (state: VehicleState) =>
  serializeCustomVehicleState(state, identity).vehicleEditor.weightClass;

afterEach(() => {
  clearAllVehicleStores(true);
  localStorage.clear();
});

describe('the store derives the vehicle weight class (3.2.7)', () => {
  it('holds no weightClass field; the selector reads the owner', () => {
    const state = createDefaultVehicleState(options());
    expect(state).not.toHaveProperty('weightClass');
    expect(selectVehicleWeightClass(state)).toBe(WeightClass.ASSAULT);
  });

  it('follows tonnage, unit type and motion type edits', () => {
    const store = createNewVehicleStore(
      options({
        tonnage: 39,
        unitType: UnitType.SUPPORT_VEHICLE,
        motionType: GroundMotionType.TRACKED,
      }),
    );
    const cls = () => selectVehicleWeightClass(store.getState());
    expect(cls()).toBe(WeightClass.MEDIUM_SUPPORT);
    store.getState().setTonnage(60);
    expect(cls()).toBe(WeightClass.MEDIUM_SUPPORT);
    store.getState().setMotionType(GroundMotionType.HOVER);
    expect(cls()).toBe(WeightClass.LARGE_SUPPORT);
    store.getState().setTonnage(4.5);
    expect(cls()).toBe(WeightClass.SMALL_SUPPORT);
    expect(store.getState()).not.toHaveProperty('weightClass');
  });
});

describe('load ignores a saved vehicleEditor.weightClass (3.2.7)', () => {
  it('a saved 80 t vehicle with weightClass Light loads as Assault', () => {
    const saved = serializeCustomVehicleState(
      createDefaultVehicleState(options()),
      identity,
    );
    const stale = {
      ...saved,
      vehicleEditor: { ...saved.vehicleEditor, weightClass: WeightClass.LIGHT },
    };
    const state = mapToVehicleState(stale);
    expect(state).not.toHaveProperty('weightClass');
    expect(selectVehicleWeightClass(state)).toBe(WeightClass.ASSAULT);
    expect(savedClass(state)).toBe(WeightClass.ASSAULT);
  });

  it('a restored draft at a different tonnage derives the restored tonnage class', () => {
    const store = createNewVehicleStore(options({ tonnage: 20 }));
    store.getState().setTonnage(80); // persisted draft now holds 80 t
    clearAllVehicleStores(false); // keep the draft in storage
    const restored = hydrateOrCreateVehicle(ID, options({ tonnage: 20 }));
    expect(restored.getState().tonnage).toBe(80);
    expect(selectVehicleWeightClass(restored.getState())).toBe(
      WeightClass.ASSAULT,
    );
    expect(savedClass(restored.getState())).toBe(WeightClass.ASSAULT);
  });
});

describe('save keeps writing the derived class for older builds (lead call)', () => {
  it('an old file that has the field parses, and a file without it parses', () => {
    const { vehicleEditor } = serializeCustomVehicleState(
      createDefaultVehicleState(options()),
      identity,
    );
    expect(
      vehicleEditorSchema.parse({
        ...vehicleEditor,
        weightClass: WeightClass.MEDIUM,
      }).weightClass,
    ).toBe(WeightClass.MEDIUM);
    const { weightClass: _dropped, ...withoutField } = vehicleEditor;
    expect(() => vehicleEditorSchema.parse(withoutField)).not.toThrow();
  });

  it('a new save writes the derived value, never a stale stored one', () => {
    const tank = {
      ...createDefaultVehicleState(options()),
      weightClass: WeightClass.LIGHT,
    } as VehicleState;
    expect(savedClass(tank)).toBe(WeightClass.ASSAULT);
    const hover = createDefaultVehicleState(
      options({
        tonnage: 60,
        unitType: UnitType.SUPPORT_VEHICLE,
        motionType: GroundMotionType.HOVER,
      }),
    );
    expect(savedClass(hover)).toBe(WeightClass.LARGE_SUPPORT);
  });
});
