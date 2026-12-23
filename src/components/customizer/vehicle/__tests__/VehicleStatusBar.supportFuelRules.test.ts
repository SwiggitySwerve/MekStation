/**
 * The support vehicle fuel cases of the engine's `supportFuelRules.test.ts`
 * that go through the vehicle status bar (`validateStatusBarState`); its header
 * lists the pinned upstream rules.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '@/components/customizer/vehicle/VehicleStatusBar';
import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import supportLocationFixtures from '@/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  parseSupportBlk,
  supportHandler,
  supportSourceInput,
} from '@/utils/construction/vehicle/__tests__/supportFuelRules.test-helpers';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import {
  validateVehicleSourceRules,
  VehicleSourceField,
} from '@/utils/construction/vehicle/sourceRules';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

function loadCanonicalVehicleJson(file: string) {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', file),
      'utf8',
    ),
  );
}

describe('Pinned Air Car fuel requirement parity (native BLK + live editor + status bar)', () => {
  const airCarBlk =
    supportLocationFixtures.rows.find((r) => r.path.endsWith('/Air Car.blk'))
      ?.content ?? '';

  it('emits the proven ICE fuel diagnostic on Air Car across native BLK, editor projection, and status bar', () => {
    expect(airCarBlk).not.toBe('');
    const expectedFuel =
      'Support vehicles with ICE engine must allocate some weight for fuel.';

    const nativeUnit = parseSupportBlk(airCarBlk);
    expect(nativeUnit.fuelTonnage).toBe(0);
    expect(validateVehicleSourceRules(nativeUnit).errors).toContain(
      expectedFuel,
    );
    expect(supportHandler.validate(nativeUnit).errors).toContain(expectedFuel);

    const editorState = mapToVehicleState(
      loadCanonicalVehicleJson('Air Car.json'),
    );
    expect(editorState.fuelTonnage).toBe(0);
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(editorState),
      ).errors,
    ).toContain(expectedFuel);

    const status = validateStatusBarState(
      editorState,
      calculateWeightBreakdown(editorState, true),
    );
    expect(status.isComplete).toBe(true);
    expect(status.isValid).toBe(false);
    expect(status.errors).toContainEqual({
      ruleId: 'VAL-VEHICLE-SOURCE',
      sourceField: VehicleSourceField.FUEL,
      message: expectedFuel,
    });
  });

  it('clears the fuel diagnostic when Air Car allocates positive fuel in both native and live editor paths', () => {
    const withFuelBlk = airCarBlk.replace(
      /<fuel>\s*0\.0\s*<\/fuel>/i,
      '<fuel>\n1.0\n</fuel>',
    );
    const nativeUnit = parseSupportBlk(withFuelBlk);
    expect(
      validateVehicleSourceRules(nativeUnit).errors.filter((e) =>
        e.includes('weight for fuel'),
      ),
    ).toEqual([]);

    const editorState = {
      ...mapToVehicleState(loadCanonicalVehicleJson('Air Car.json')),
      fuelTonnage: 1.0,
    };
    expect(
      validateStatusBarState(
        editorState,
        calculateWeightBreakdown(editorState, true),
      ).errors.filter((e) => e.message.includes('weight for fuel')),
    ).toEqual([]);
  });
});

describe('Absent partial inputs vs authoritative zero vs malformed inputs', () => {
  it.each([
    -1,
    -0.001,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ])(
    'does not conflate malformed fuelTonnage (%s) with authoritative zero in source rules or status bar',
    (badFuel) => {
      // Source rule abstains instead of falsely claiming zero-fuel requirement
      expect(
        validateVehicleSourceRules(
          supportSourceInput({
            engineType: blkEngineCode('ICE'),
            fuelTonnage: badFuel,
          }),
        ).errors,
      ).toEqual([]);

      // Live editor status bar fails closed (incomplete & invalid) without bogus fuel-required error
      const editorState = {
        ...createDefaultVehicleState({
          name: 'Malformed Fuel SV',
          tonnage: 40,
          techBase: TechBase.INNER_SPHERE,
          motionType: GroundMotionType.WHEELED,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
        year: 3050,
        engineType: EngineType.ICE,
        engineTechRating: 3,
        structuralTechRating: 3,
        usesBarArmor: true,
        barRating: 7,
        armorTechRating: 3,
        armorTonnage: 1,
        fuelTonnage: badFuel,
      };
      const status = validateStatusBarState(
        editorState,
        calculateWeightBreakdown(editorState, true),
      );
      expect(status.isComplete).toBe(false);
      expect(status.isValid).toBe(false);
      expect(status.errors).toEqual([]);
    },
  );
});
