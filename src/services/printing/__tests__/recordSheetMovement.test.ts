import { buildInfantryUnitObject } from '@/components/customizer/infantry/buildInfantryUnitObject';
import { buildProtoMechUnitObject } from '@/components/customizer/protomech/buildProtoMechUnitObject';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { bindInfantry } from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { renderInfantrySVG } from '@/services/printing/svgRecordSheetRenderer/infantryRenderer';
import { bindProtoMech } from '@/services/printing/svgRecordSheetRenderer/protomech/bindings';
import { renderProtoMechSVG } from '@/services/printing/svgRecordSheetRenderer/protoMechRenderer';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import {
  InfantryRecordSheetDataSchema,
  ProtoMechRecordSheetDataSchema,
} from '@/types/printing/RecordSheetSchemas';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';

import {
  infantrySourceState,
  initializeEquipment,
} from './catalogRecordSheets.helpers';

beforeAll(initializeEquipment);
const service = new RecordSheetService();

// MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878, PrintProtoMek.java:91-102,181-188,
// PrintEntity.java:907-928. A boosted run must not replace the unboosted number.
it.each([
  [ProtoChassis.BIPED, 6, false, '9'],
  [ProtoChassis.QUAD, 5, false, '8'],
  [ProtoChassis.BIPED, 5, true, '8 [10]'],
  [ProtoChassis.GLIDER, 4, false, '6'],
] as const)(
  'prints %s walk %i and its run (booster %s)',
  (chassisType, walkMP, hasMyomerBooster, run) => {
    const source = {
      ...createDefaultProtoMechState({ chassisType }),
      walkMP,
      hasMyomerBooster,
    };
    const sheet = ProtoMechRecordSheetDataSchema.parse(
      service.extractData(buildProtoMechUnitObject({ ...source, source })),
    );
    const { texts } = bindProtoMech(sheet);
    expect(texts.mpWalk).toBe(String(walkMP));
    expect(texts.mpRun).toBe(run);
    expect(texts.mpGround).toBe(
      chassisType === ProtoChassis.GLIDER ? '1' : undefined,
    );
    expect(renderProtoMechSVG(sheet)).toContain(`Run: ${run}`);
  },
);

it('labels underwater movement with the mounted ProtoMech UMU count', () => {
  const source = createDefaultProtoMechState();
  source.equipment = ['left', 'right'].map((id) => ({
    id,
    equipmentId: 'ProtoMechUMU',
    name: 'UMU',
    location: ProtoMechLocation.TORSO,
  }));
  const sheet = ProtoMechRecordSheetDataSchema.parse(
    service.extractData(buildProtoMechUnitObject({ ...source, source })),
  );
  expect(bindProtoMech(sheet).texts).toMatchObject({
    lblJump: 'Underwater:',
    mpJump: '2',
  });
  expect(renderProtoMechSVG(sheet)).toContain('Underwater: 2');
});

// PrintInfantry.java:130-202,516-523 at the same pin. These are current editor
// values, including an edited Jump MP below the motive default.
it.each([
  [
    SquadMotionType.FOOT,
    InfantryMotive.FOOT,
    'Leg',
    0,
    0,
    0,
    'Ground',
    '0*',
    undefined,
  ],
  [
    SquadMotionType.JUMP,
    InfantryMotive.JUMP,
    'Jump',
    1,
    2,
    0,
    'Jump',
    '2',
    '1',
  ],
  [
    SquadMotionType.JUMP,
    InfantryMotive.JUMP,
    'Jump',
    0,
    4,
    0,
    'Jump',
    '4',
    '0*',
  ],
  [
    SquadMotionType.MOTORIZED,
    InfantryMotive.MOTORIZED,
    'Motorized',
    2,
    0,
    0,
    'Motorized',
    '2',
    undefined,
  ],
  [
    SquadMotionType.WHEELED,
    InfantryMotive.MECHANIZED_WHEELED,
    'Wheeled',
    3,
    0,
    0,
    'Mechanized Wheeled',
    '3',
    undefined,
  ],
  [
    SquadMotionType.VTOL,
    InfantryMotive.MECHANIZED_VTOL,
    'Microlite',
    1,
    5,
    0,
    'VTOL (Microlite)',
    '5',
    undefined,
  ],
  [
    SquadMotionType.VTOL,
    InfantryMotive.MECHANIZED_VTOL,
    'Microcopter',
    1,
    4,
    0,
    'VTOL (Micro-copter)',
    '4',
    undefined,
  ],
  [
    SquadMotionType.UMU,
    InfantryMotive.FOOT,
    'SCUBA',
    1,
    0,
    1,
    'SCUBA',
    '1',
    undefined,
  ],
  [
    SquadMotionType.UMU,
    InfantryMotive.FOOT,
    'Motorized SCUBA',
    1,
    0,
    2,
    'SCUBA (Motorized)',
    '2',
    undefined,
  ],
  [
    SquadMotionType.UMU,
    InfantryMotive.FOOT,
    'Submarine',
    0,
    0,
    3,
    'Mechanized SCUBA',
    '3',
    undefined,
  ],
  [
    SquadMotionType.BEAST,
    InfantryMotive.FOOT,
    'Beast:Hipposaur',
    1,
    0,
    2,
    'Mechanized SCUBA [beast: Hipposaur]',
    '2',
    '1',
  ],
] as const)(
  'prints the current %s infantry values (%s, %s, ground %i)',
  (
    motionType,
    infantryMotive,
    declaration,
    groundMP,
    jumpMP,
    umuMP,
    mode,
    primary,
    secondary,
  ) => {
    const source = {
      ...infantrySourceState(),
      motionType,
      infantryMotive,
      groundMP,
      jumpMP,
      umuMP,
      // Typed in by hand; else the sheet prints what the design gives.
      manualMPOverride: true,
      ...(motionType === SquadMotionType.BEAST
        ? { beastMount: declaration }
        : { motiveDeclaration: declaration }),
    };
    const sheet = InfantryRecordSheetDataSchema.parse(
      service.extractData(buildInfantryUnitObject(source)),
    );
    const { texts } = bindInfantry(sheet);
    expect(texts.mp_1).toBe(primary);
    expect(texts.movement_mode_1).toBe(mode);
    expect(texts.mp_2).toBe(secondary);
    expect(texts.movement_mode_2).toBe(secondary ? 'Ground' : undefined);
    const fallback = renderInfantrySVG(sheet);
    expect(fallback).toContain(`${mode} ${primary}`);
    if (secondary) expect(fallback).toContain(`Ground ${secondary}`);
  },
);

it('shows MP as unavailable when a beast platoon names no mount', () => {
  const source = {
    ...createDefaultInfantryState({ infantryMotive: InfantryMotive.JUMP }),
    motionType: SquadMotionType.BEAST,
    beastMount: undefined,
  };
  const sheet = service.extractData(buildInfantryUnitObject(source));
  if (sheet.unitType !== 'infantry') throw new Error('Wrong sheet');
  expect(bindInfantry(sheet).texts).toMatchObject({
    mp_1: '-',
    movement_mode_1: 'Jump',
  });
});

it('preserves the infantry damage row through the same schema as movement', () => {
  const source = createDefaultInfantryState();
  const sheet = service.extractData(buildInfantryUnitObject(source));
  if (sheet.unitType !== 'infantry') throw new Error('Wrong sheet');
  expect(sheet.primaryWeapon.infantryDamage).toBeGreaterThan(0);
  const damageTexts = (data: typeof sheet) =>
    Object.entries(bindInfantry(data).texts).filter(([id]) =>
      id.startsWith('damage_'),
    );
  expect(damageTexts(sheet)).toHaveLength(30);
  expect(damageTexts(InfantryRecordSheetDataSchema.parse(sheet))).toEqual(
    damageTexts(sheet),
  );
});
