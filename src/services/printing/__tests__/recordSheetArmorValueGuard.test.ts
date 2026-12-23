/**
 * A record sheet never draws a NaN, undefined or infinite armor value. The
 * shared render step (preview, print and PDF all call getSVGString or
 * getSVGPages) refuses such data with a named error before any template is
 * fetched, and the preview reports it the way it reports a template failure.
 */
import fs from 'fs';
import path from 'path';

import type { IUnitConfig } from '@/services/printing/recordsheet/types';

import { renderUnitRecordSheetPreview } from '@/components/customizer/preview/RecordSheetCanvasPreview';
import { extractCapitalData } from '@/services/printing/recordsheet/dataExtractors.capital';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';
import { PaperSize } from '@/types/printing';
import { logger } from '@/utils/logger';

const service = new RecordSheetService();

const common = {
  id: 'fixture',
  name: 'Fixture',
  chassis: 'Fixture',
  model: 'FX-1',
  tonnage: 50,
  techBase: 'Inner Sphere',
  rulesLevel: 'Standard',
  era: '3025',
  battleValue: 1000,
};

function mech(allocation: Partial<IUnitConfig['armor']['allocation']>) {
  return {
    ...common,
    configuration: 'Biped',
    engine: { type: 'Fusion', rating: 200 },
    gyro: { type: 'Standard' },
    structure: { type: 'Standard' },
    armor: {
      type: 'Standard',
      allocation: {
        head: 9,
        centerTorso: 20,
        centerTorsoRear: 6,
        leftTorso: 16,
        leftTorsoRear: 4,
        rightTorso: 16,
        rightTorsoRear: 4,
        leftArm: 12,
        rightArm: 12,
        leftLeg: 16,
        rightLeg: 16,
        ...allocation,
      },
    },
    heatSinks: { type: 'Single', count: 10 },
    movement: { walkMP: 4, runMP: 6, jumpMP: 0 },
    equipment: [],
  } satisfies IUnitConfig;
}

const fetchSpy = jest.fn(async (input: unknown) => {
  throw new Error(`No template may load for invalid armor: ${String(input)}`);
});

beforeEach(() => {
  fetchSpy.mockClear();
  global.fetch = fetchSpy as unknown as typeof fetch;
});

function armorError(unitType: string, location: string, value: string) {
  return {
    name: 'RecordSheetArmorValueError',
    code: 'RECORD_SHEET_ARMOR_VALUE',
    details: { unitType, location, value },
  };
}

function capitalData() {
  const root = 'public/data/units/capital';
  const [entry] = JSON.parse(
    fs.readFileSync(path.join(root, 'index.json'), 'utf8'),
  ).units as { path: string }[];
  const source = UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(root, entry.path), 'utf8')),
  );
  if (!isDefinitionForFamily('capital', source))
    throw new Error('Wrong catalog family');
  return extractCapitalData(source);
}

describe('record-sheet armor value guard', () => {
  it('refuses a mech location whose armor is NaN before loading the template', async () => {
    const data = service.extractData(mech({ head: NaN }));
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('mech', 'Head', 'NaN'),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses an undefined mech armor value from an untyped allocation', async () => {
    const allocation = { ...mech({}).armor.allocation } as Record<
      string,
      number
    >;
    delete allocation.leftArm;
    const data = service.extractData({
      ...mech({}),
      armor: {
        type: 'Standard',
        allocation: allocation as IUnitConfig['armor']['allocation'],
      },
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('mech', 'Left Arm', 'undefined'),
    );
  });

  it('refuses a NaN mech rear armor value', async () => {
    const data = service.extractData(mech({ centerTorsoRear: NaN }));
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('mech', 'Center Torso (Rear)', 'NaN'),
    );
  });

  it('refuses NaN vehicle armor instead of drawing it on any sheet', async () => {
    const data = service.extractData({
      ...common,
      type: 'vehicle',
      motionType: 'Tracked',
      turretConfig: 'None',
      cruiseMP: 4,
      flankMP: 6,
      armorAllocation: { Front: { current: NaN }, Rear: { current: 10 } },
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('vehicle', 'Front', 'NaN'),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses infinite aerospace arc armor', async () => {
    const data = service.extractData({
      ...common,
      type: 'aerospace',
      armorArcs: { Nose: { current: 10 }, Aft: { current: Infinity } },
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('aerospace', 'Aft', 'Infinity'),
    );
  });

  it('refuses NaN battle-armor trooper armor', async () => {
    const data = service.extractData({
      ...common,
      type: 'battlearmor',
      squadSize: 2,
      troopers: [
        { index: 1, armorPips: 5, maximumArmorPips: 5 },
        { index: 2, armorPips: NaN, maximumArmorPips: 5 },
      ],
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('battlearmor', 'Trooper 2', 'NaN'),
    );
  });

  it('refuses NaN ProtoMech location armor', async () => {
    const data = service.extractData({
      ...common,
      type: 'protomech',
      pointSize: 1,
      protos: [
        {
          index: 1,
          armorByLocation: { Torso: { current: NaN, maximum: 8 } },
        },
      ],
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('protomech', 'ProtoMech 1 Torso', 'NaN'),
    );
  });

  // The skeleton fallback prints maxima as "current/maximum"; battle armor
  // prints its maximum as empty pips.
  it('refuses a NaN battle-armor trooper maximum', async () => {
    const data = service.extractData({
      ...common,
      type: 'battlearmor',
      squadSize: 1,
      troopers: [{ index: 1, armorPips: 5, maximumArmorPips: NaN }],
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('battlearmor', 'Trooper 1 (Maximum)', 'NaN'),
    );
  });

  it('refuses a NaN ProtoMech location maximum', async () => {
    const data = service.extractData({
      ...common,
      type: 'protomech',
      pointSize: 1,
      protos: [
        { index: 1, armorByLocation: { Torso: { current: 5, maximum: NaN } } },
      ],
    });
    await expect(service.getSVGString(data)).rejects.toMatchObject(
      armorError('protomech', 'ProtoMech 1 Torso (Maximum)', 'NaN'),
    );
  });

  it('refuses a stated non-finite vehicle or aerospace maximum', async () => {
    const vehicle = service.extractData({
      ...common,
      type: 'vehicle',
      motionType: 'Tracked',
      turretConfig: 'None',
      cruiseMP: 4,
      flankMP: 6,
      armorAllocation: { Front: { current: 10, maximum: Infinity } },
    });
    await expect(service.getSVGString(vehicle)).rejects.toMatchObject(
      armorError('vehicle', 'Front (Maximum)', 'Infinity'),
    );
    const aero = service.extractData({
      ...common,
      type: 'aerospace',
      armorArcs: { Nose: { current: 10, maximum: NaN } },
    });
    await expect(service.getSVGString(aero)).rejects.toMatchObject(
      armorError('aerospace', 'Nose (Maximum)', 'NaN'),
    );
  });

  it('refuses NaN capital arc armor on every page path', async () => {
    const data = capitalData();
    const [first, ...rest] = data.armor;
    const broken = { ...data, armor: [{ ...first, points: NaN }, ...rest] };
    await expect(service.getSVGPages(broken)).rejects.toMatchObject(
      armorError('capital', first.arc, 'NaN'),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lets finite armor through to the template loader', async () => {
    // Arms carry no rear armor: an absent rear value is not a printed figure.
    // The template loader runs (and here reports its own named error).
    const data = service.extractData(mech({ head: 0 }));
    await expect(service.getSVGString(data)).rejects.toMatchObject({
      name: 'AssetLoadError',
    });
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('shows the error in the preview the way a template failure is shown', async () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const drawn: string[] = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillRect: () => {},
        fillText: (text: string) => drawn.push(text),
      }),
    } as unknown as HTMLCanvasElement;
    await renderUnitRecordSheetPreview({
      canvas,
      unitObject: mech({ rightLeg: NaN }),
      paperSize: PaperSize.LETTER,
      errorMessage: 'Preview failed',
    });
    expect(error).toHaveBeenCalledWith(
      'Preview failed',
      expect.objectContaining(armorError('mech', 'Right Leg', 'NaN')),
    );
    expect(drawn).toContain('Record sheet unavailable');
    expect(fetchSpy).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
