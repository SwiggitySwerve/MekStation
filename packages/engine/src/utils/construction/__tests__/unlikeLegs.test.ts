/**
 * What the legs of a FrankenMek add to its piloting rolls (MegaMek 48fcb2f64
 * Mek.java:1011-1049, 4119-4128).
 */
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';

import { createFrankenStructure, unlikeLegsModifier } from '../frankenMek';

const { BIPED, QUAD, TRIPOD } = MechConfiguration;

function modifier(
  configuration: MechConfiguration,
  tonnage: Record<string, number>,
  types: Record<string, string> = {},
) {
  const whole = createFrankenStructure(60, configuration, 'STANDARD');
  return unlikeLegsModifier(
    {
      ...whole,
      locationTonnage: { ...whole.locationTonnage, ...tonnage },
      typeByLocation: { ...whole.typeByLocation, ...types },
    },
    60,
    configuration,
  );
}

it.each([
  ['alike legs', BIPED, {}, {}, 0],
  ['an unlike arm', BIPED, { LEFT_ARM: 70 }, { LEFT_ARM: 'ENDO_STEEL' }, 0],
  ['two tonnages', BIPED, { LEFT_LEG: 70 }, {}, 2],
  [
    'two tonnages and types',
    BIPED,
    { LEFT_LEG: 70 },
    { LEFT_LEG: 'ENDO_STEEL' },
    2,
  ],
  ['two types', BIPED, {}, { LEFT_LEG: 'ENDO_STEEL' }, 1],
  [
    'one type of two tech bases',
    BIPED,
    {},
    { LEFT_LEG: 'ENDO_COMPOSITE', RIGHT_LEG: 'ENDO_COMPOSITE_CLAN' },
    1,
  ],
  ['one type under two spellings', BIPED, {}, { LEFT_LEG: 'Standard' }, 0],
  ['a rear leg of another tonnage', QUAD, { REAR_LEFT_LEG: 70 }, {}, 2],
  ['a front leg of another tonnage', QUAD, { FRONT_LEFT_LEG: 70 }, {}, 1],
  ['a center leg of another tonnage', TRIPOD, { CENTER_LEG: 70 }, {}, 1],
] as const)('%s', (_name, configuration, tonnage, types, expected) => {
  expect(modifier(configuration, tonnage, types)).toBe(expected);
});

it('is nothing for a unit that is no FrankenMek', () => {
  expect(unlikeLegsModifier({ type: 'STANDARD' }, 60, BIPED)).toBe(0);
});
