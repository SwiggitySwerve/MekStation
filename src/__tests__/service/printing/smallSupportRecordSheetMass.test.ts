/**
 * End-to-end projection tests for small support vehicle and fixed-wing support
 * record-sheet mass formatting.
 *
 * Verifies the full path:
 *   customizer builder -> RecordSheetService.extractData -> Zod schema ->
 *   template bindings (`bindVehicle` / `bindAerospace`) and fallback SVGs
 *   (`renderVehicleSVG` / `renderAerospaceSVG`),
 * matching pinned MegaMekLab `PrintEntity.java:433-438`
 * (`megameklab@62bf19360382049e2e6a1e8f24e859e27bdc5878`).
 */

import { buildAerospaceUnitObject } from '@/components/customizer/aerospace/buildAerospaceUnitObject';
import { buildVehicleUnitObject } from '@/components/customizer/vehicle/buildVehicleUnitObject';
import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { bindAerospace } from '@/services/printing/svgRecordSheetRenderer/aerospace/bindings';
import { renderAerospaceSVG } from '@/services/printing/svgRecordSheetRenderer/aerospaceRenderer';
import { bindVehicle } from '@/services/printing/svgRecordSheetRenderer/vehicle/bindings';
import { renderVehicleSVG } from '@/services/printing/svgRecordSheetRenderer/vehicleRenderer';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceRecordSheetDataSchema,
  VehicleRecordSheetDataSchema,
} from '@/types/printing/RecordSheetSchemas';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

const service = getRecordSheetService();

describe('small support vehicle & FWS record-sheet mass projection', () => {
  it('projects < 5 t support vehicles through buildVehicleUnitObject to kg while keeping raw header.tonnage', () => {
    const state = createDefaultVehicleState({
      name: 'Hoodling Sensor HoverJeep',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.SUPPORT_VEHICLE,
      motionType: GroundMotionType.HOVER,
    });
    const unitObject = buildVehicleUnitObject(state);
    const extracted = VehicleRecordSheetDataSchema.parse(
      service.extractData(unitObject),
    );
    expect(extracted.isSupportVehicle).toBe(true);
    expect(extracted.header.tonnage).toBe(4.999);
    expect(bindVehicle(extracted).texts.tonnage).toBe('4,999 kg');

    const svg = renderVehicleSVG(extracted);
    expect(svg).toContain('>4,999 kg ·');
    expect(svg).not.toContain('4,999 kgt');
    expect(svg).not.toContain('4.999t');
  });

  it('projects 5 t medium support vehicle and < 5 t non-support vehicle as tons, never kg', () => {
    const mediumSv = createDefaultVehicleState({
      name: 'Medium Support 5t',
      tonnage: 5,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.SUPPORT_VEHICLE,
      motionType: GroundMotionType.WHEELED,
    });
    const mediumData = VehicleRecordSheetDataSchema.parse(
      service.extractData(buildVehicleUnitObject(mediumSv)),
    );
    expect(mediumData.isSupportVehicle).toBe(true);
    expect(bindVehicle(mediumData).texts.tonnage).toBe('5');
    expect(renderVehicleSVG(mediumData)).toContain('>5t ·');

    const nonSupport = createDefaultVehicleState({
      name: 'Non-Support Sub-5t',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.VEHICLE,
      motionType: GroundMotionType.TRACKED,
    });
    const nonSupportData = VehicleRecordSheetDataSchema.parse(
      service.extractData(buildVehicleUnitObject(nonSupport)),
    );
    expect(nonSupportData.isSupportVehicle).toBe(false);
    expect(bindVehicle(nonSupportData).texts.tonnage).toBe('5');
    const svg = renderVehicleSVG(nonSupportData);
    expect(svg).toContain('>5t ·');
    expect(svg).not.toContain('4,999 kg');
    expect(svg).not.toContain('4.999');
  });

  it('preserves Support Vehicle type hint on direct RecordSheetService.extractData calls', () => {
    const extracted = VehicleRecordSheetDataSchema.parse(
      service.extractData({
        id: 'direct-sv',
        name: 'Tracked Quad',
        chassis: 'Tracked Quad',
        model: 'Standard',
        tonnage: 2.263,
        techBase: 'Inner Sphere',
        rulesLevel: 'Standard',
        era: 'Dark Age',
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
    );
    expect(extracted.isSupportVehicle).toBe(true);
    expect(bindVehicle(extracted).texts.tonnage).toBe('2,263 kg');
  });

  it('projects < 5 t Fixed-Wing Support through buildAerospaceUnitObject to kg while keeping raw header.tonnage', () => {
    const state = createDefaultAerospaceState({
      name: 'Boomerang Spotter Plane',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    });
    const unitObject = buildAerospaceUnitObject(state);
    const extracted = AerospaceRecordSheetDataSchema.parse(
      service.extractData(unitObject),
    );
    expect(extracted.isFixedWingSupport).toBe(true);
    expect(extracted.header.tonnage).toBe(4.999);
    expect(bindAerospace(extracted).texts.tonnage).toBe('4,999 kg');

    const svg = renderAerospaceSVG(extracted);
    expect(svg).toContain('>4,999 kg ·');
    expect(svg).not.toContain('4,999 kgt');
    expect(svg).not.toContain('4.999t');
  });

  it('projects 5 t medium FWS, non-FWS fighter, and small craft as tons, never kg', () => {
    const mediumFws = createDefaultAerospaceState({
      name: 'Medium FWS 5t',
      tonnage: 5,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    });
    const mediumData = AerospaceRecordSheetDataSchema.parse(
      service.extractData(buildAerospaceUnitObject(mediumFws)),
    );
    expect(mediumData.isFixedWingSupport).toBe(true);
    expect(bindAerospace(mediumData).texts.tonnage).toBe('5');
    expect(renderAerospaceSVG(mediumData)).toContain('>5t ·');

    const nonFws = createDefaultAerospaceState({
      name: 'Conventional Fighter',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: false,
    });
    const nonFwsData = AerospaceRecordSheetDataSchema.parse(
      service.extractData(buildAerospaceUnitObject(nonFws)),
    );
    expect(nonFwsData.isFixedWingSupport).toBe(false);
    expect(bindAerospace(nonFwsData).texts.tonnage).toBe('5');
    const nonFwsSvg = renderAerospaceSVG(nonFwsData);
    expect(nonFwsSvg).toContain('>5t ·');
    expect(nonFwsSvg).not.toContain('4,999 kg');
    expect(nonFwsSvg).not.toContain('4.999');

    const smallCraft = createDefaultAerospaceState({
      name: 'Small Craft',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      isSmallCraft: true,
      isFixedWingSupport: true,
    });
    const smallCraftData = AerospaceRecordSheetDataSchema.parse(
      service.extractData(buildAerospaceUnitObject(smallCraft)),
    );
    expect(smallCraftData.isFixedWingSupport).toBe(false);
    expect(bindAerospace(smallCraftData).texts.tonnage).toBe('5');
  });
});
