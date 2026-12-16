/**
 * A record sheet never prints an unknown Battle Value as 0. A BV that is
 * undefined, null or NaN stays absent from the header (like an absent cost),
 * and every sheet prints it as unavailable, the capital sheet's existing text
 * for a BV it does not have. A real BV of 0 still prints 0.
 *
 * An infantry field gun from the editor carries no range facts, so its
 * ranges print as dashes like its unknown damage, never as 0.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import type { IUnitConfig } from '@/services/printing/recordsheet/types';
import type { IRecordSheetData } from '@/types/printing';

import { resetMmDataAssetService } from '@/services/assets/MmDataAssetService';
import { extractHeader } from '@/services/printing/recordsheet/dataExtractors';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { bindAerospace } from '@/services/printing/svgRecordSheetRenderer/aerospace/bindings';
import { bindBattleArmor } from '@/services/printing/svgRecordSheetRenderer/battlearmor/bindings';
import { bindInfantry } from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { bindProtoMech } from '@/services/printing/svgRecordSheetRenderer/protomech/bindings';
import { INFANTRY_TEMPLATE_IDS } from '@/services/printing/svgRecordSheetRenderer/templateElementIds';
import { bindVehicle } from '@/services/printing/svgRecordSheetRenderer/vehicle/bindings';
import { logger } from '@/utils/logger';

import { mockBipedPipSVG } from './recordSheetAssets';

const service = new RecordSheetService();

type SheetOf<K extends IRecordSheetData['unitType']> = Extract<
  IRecordSheetData,
  { unitType: K }
>;

function sheetOf<K extends IRecordSheetData['unitType']>(
  kind: K,
  data: IRecordSheetData,
): SheetOf<K> {
  if (data.unitType !== kind) throw new Error(`Expected a ${kind} sheet`);
  return data as SheetOf<K>;
}

const identity = {
  id: 'fixture',
  name: 'Fixture',
  chassis: 'Fixture',
  model: 'FX-1',
  tonnage: 50,
  techBase: 'Inner Sphere',
  rulesLevel: 'Standard',
  era: '3025',
};

/** Failure values a caller can hand over: undefined, a stray null, NaN, an overflow. */
const UNKNOWN_BV: readonly [string, number | undefined][] = [
  ['undefined', undefined],
  ['null', null as unknown as number],
  ['NaN', NaN],
  ['Infinity', Infinity],
  ['-Infinity', -Infinity],
];

function mech(battleValue: number | undefined): IUnitConfig {
  return {
    ...identity,
    battleValue,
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
      },
    },
    heatSinks: { type: 'Single', count: 10 },
    movement: { walkMP: 4, runMP: 6, jumpMP: 0 },
    equipment: [],
  };
}

const vehicle = (battleValue: number | undefined) =>
  sheetOf(
    'vehicle',
    service.extractData({
      ...identity,
      battleValue,
      type: 'vehicle',
      motionType: 'Tracked',
      turretConfig: 'None',
      cruiseMP: 4,
      flankMP: 6,
      armorAllocation: { Front: { current: 10 }, Rear: { current: 8 } },
    }),
  );

const aerospace = (battleValue: number | undefined) =>
  sheetOf(
    'aerospace',
    service.extractData({
      ...identity,
      battleValue,
      type: 'aerospace',
      structuralIntegrity: 5,
      safeThrust: 5,
      maxThrust: 8,
      armorArcs: { Nose: { current: 10 }, Aft: { current: 8 } },
    }),
  );

const battleArmor = (battleValue: number | undefined) =>
  sheetOf(
    'battlearmor',
    service.extractData({
      ...identity,
      battleValue,
      type: 'battlearmor',
      squadSize: 1,
      troopers: [{ index: 1, armorPips: 5, maximumArmorPips: 5 }],
    }),
  );

const infantry = (battleValue: number | undefined) =>
  sheetOf(
    'infantry',
    service.extractData({
      ...identity,
      battleValue,
      type: 'infantry',
      primaryWeapon: 'Rifle',
    }),
  );

const protoMech = (battleValue: number | undefined) =>
  sheetOf(
    'protomech',
    service.extractData({
      ...identity,
      battleValue,
      type: 'protomech',
      pointSize: 1,
      protos: [
        { index: 1, armorByLocation: { Torso: { current: 4, maximum: 8 } } },
      ],
    }),
  );

/** The header needs only two text fields. The listed diagrams load separately. */
const MECH_TEMPLATE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="576" height="756"><text id="type"/><text id="bv"/></svg>';

describe('header extraction keeps an unknown BV absent', () => {
  it.each(UNKNOWN_BV)('%s BV is absent, not 0', (_label, battleValue) => {
    const header = extractHeader({ ...identity, battleValue });
    expect(header).not.toHaveProperty('battleValue');
  });

  it('keeps a real computed BV of 0', () => {
    expect(extractHeader({ ...identity, battleValue: 0 }).battleValue).toBe(0);
  });

  it('keeps a computed BV', () => {
    expect(extractHeader({ ...identity, battleValue: 1234 }).battleValue).toBe(
      1234,
    );
  });

  it.each(UNKNOWN_BV)(
    'every family drops a %s BV from its extracted header',
    (_label, battleValue) => {
      for (const data of [
        service.extractData(mech(battleValue)),
        vehicle(battleValue),
        aerospace(battleValue),
        battleArmor(battleValue),
        infantry(battleValue),
        protoMech(battleValue),
      ])
        expect(data.header).not.toHaveProperty('battleValue');
    },
  );
});

describe('every sheet prints an unknown BV as unavailable', () => {
  beforeEach(() => {
    resetMmDataAssetService();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['unknown', undefined, 'unavailable'],
    ['zero', 0, '0'],
    ['computed', 1234, (1234).toLocaleString()],
  ] as const)(
    'mech template prints a %s BV as expected',
    async (_label, battleValue, printed) => {
      const data = sheetOf('mech', service.extractData(mech(battleValue)));
      jest.spyOn(global, 'fetch').mockImplementation(
        async (request) =>
          ({
            ok: true,
            text: async () =>
              String(request).includes('/biped_pips/')
                ? mockBipedPipSVG(String(request), data.structure)
                : MECH_TEMPLATE,
            json: async () => {
              throw new Error('no config');
            },
            headers: new Headers({ 'content-type': 'image/svg+xml' }),
          }) as unknown as Response,
      );
      const doc = new DOMParser().parseFromString(
        await service.getSVGString(data),
        'image/svg+xml',
      );
      expect(doc.getElementById('bv')?.textContent).toBe(printed);
    },
  );

  it.each([
    ['vehicle', () => vehicle(undefined)],
    ['aerospace', () => aerospace(undefined)],
    ['BattleArmor', () => battleArmor(undefined)],
    ['infantry', () => infantry(undefined)],
    ['ProtoMech', () => protoMech(undefined)],
  ] as const)(
    'the %s skeleton fallback prints an unknown BV as unavailable',
    async (_label, sheet) => {
      jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
      const svg = await service.getSVGString(sheet());
      expect(svg).toContain('BV unavailable');
      expect(svg).not.toMatch(/BV 0\b|undefined|NaN|∞/);
    },
  );

  it('every templated family binds an unknown BV as unavailable', () => {
    expect([
      bindVehicle(vehicle(undefined)).texts.bv,
      bindAerospace(aerospace(undefined)).texts.bv,
      bindBattleArmor(battleArmor(undefined)).texts.bv,
      bindInfantry(infantry(undefined)).texts.bv,
      bindProtoMech(protoMech(undefined)).texts.bv,
    ]).toEqual(Array(5).fill('unavailable'));
  });

  it('a real BV of 0 still binds 0 on a templated family', () => {
    expect(bindVehicle(vehicle(0)).texts.bv).toBe('0');
  });
});

describe('infantry field gun ranges the editor does not carry', () => {
  // The editor's field gun (IInfantryFieldGun) has id, name, crew and ammo only.
  const fieldGunUnit = () =>
    sheetOf(
      'infantry',
      service.extractData({
        ...identity,
        battleValue: 100,
        type: 'infantry',
        primaryWeapon: 'Rifle',
        fieldGuns: [
          { equipmentId: 'ac-5', name: 'AC/5', crew: 5, ammoRounds: 20 },
        ],
      }),
    );

  it('stay absent instead of 0', () => {
    const data = fieldGunUnit();
    expect(data.fieldGun).toBeDefined();
    const { minimumRange, shortRange, mediumRange, longRange } =
      data.fieldGun ?? {};
    expect([minimumRange, shortRange, mediumRange, longRange]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('print as dashes on the template, like the unknown damage', () => {
    const texts = bindInfantry(fieldGunUnit()).texts;
    expect([
      texts[INFANTRY_TEMPLATE_IDS.fieldGunDmg],
      texts[INFANTRY_TEMPLATE_IDS.fieldGunShort],
      texts[INFANTRY_TEMPLATE_IDS.fieldGunMed],
      texts[INFANTRY_TEMPLATE_IDS.fieldGunLong],
    ]).toEqual(['-', '-', '-', '-']);
  });

  it('print as dashes on the skeleton fallback', async () => {
    jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
    const svg = await service.getSVGString(fieldGunUnit());
    expect(svg).toContain('Dmg: -  Min: -  Sht: -  Med: -  Lng: -');
    jest.restoreAllMocks();
  });

  it('keep explicit caller ranges, including 0', () => {
    const data = sheetOf(
      'infantry',
      service.extractData({
        ...identity,
        type: 'infantry',
        primaryWeapon: 'Rifle',
        fieldGun: {
          name: 'AC/5',
          damage: 5,
          minimumRange: 0,
          shortRange: 6,
          mediumRange: 12,
          longRange: 18,
        },
      }),
    );
    expect(data.fieldGun).toMatchObject({
      minimumRange: 0,
      shortRange: 6,
      mediumRange: 12,
      longRange: 18,
    });
  });
});
