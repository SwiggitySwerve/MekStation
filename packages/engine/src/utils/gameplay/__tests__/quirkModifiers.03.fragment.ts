import type { IAttackerState } from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';
import { parseBlkWeaponQuirkEntries } from '@/utils/serialization/weaponQuirkParsing';

import {
  UNIT_QUIRK_IDS,
  calculateAttackerQuirkModifiers,
} from '../quirkModifiers';
import {
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

describe('Weapon Quirk Parsing — BLK', () => {
  it('parses quirk_name:weapon_name entries', () => {
    const entries = ['accurate:Medium Laser', 'inaccurate:PPC'];
    const result = parseBlkWeaponQuirkEntries(entries);
    expect(result['Medium Laser']).toEqual(['accurate']);
    expect(result['PPC']).toEqual(['inaccurate']);
  });

  it('groups multiple quirks for same weapon', () => {
    const entries = ['accurate:Large Laser', 'stable_weapon:Large Laser'];
    const result = parseBlkWeaponQuirkEntries(entries);
    expect(result['Large Laser']).toEqual(['accurate', 'stable_weapon']);
  });

  it('skips entries without colon', () => {
    const entries = ['nocolon', ''];
    const result = parseBlkWeaponQuirkEntries(entries);
    expect(Object.keys(result)).toHaveLength(0);
  });
});

describe('calculateAttackerQuirkModifiers', () => {
  const baseAttacker = createTestAttackerState();
  const baseTarget = createTestTargetState();

  it('returns empty for no quirks', () => {
    const mods = calculateAttackerQuirkModifiers(
      baseAttacker,
      baseTarget,
      RangeBracket.Short,
    );
    expect(mods).toHaveLength(0);
  });

  it.each<[string, Partial<IAttackerState>, string, string | undefined]>([
    [
      'targeting quirk modifier',
      { unitQuirks: [UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT] },
      'Improved Targeting',
      undefined,
    ],
    [
      'Sensor Ghosts penalty',
      { unitQuirks: [UNIT_QUIRK_IDS.SENSOR_GHOSTS] },
      'Sensor Ghosts',
      undefined,
    ],
    [
      'weapon quirk modifiers when weaponId provided',
      { weaponQuirks: { 'wpn-1': ['accurate'] } },
      'Accurate Weapon',
      'wpn-1',
    ],
    [
      'Multi-Trac modifier for front-arc secondary',
      {
        unitQuirks: [UNIT_QUIRK_IDS.MULTI_TRAC],
        secondaryTarget: { isSecondary: true, inFrontArc: true },
      },
      'Multi-Trac',
      undefined,
    ],
  ])('returns %s', (_label, overrides, name, weaponId) => {
    const mods = calculateAttackerQuirkModifiers(
      { ...baseAttacker, ...overrides },
      baseTarget,
      RangeBracket.Short,
      weaponId,
    );
    expect(mods.some((m) => m.name === name)).toBe(true);
  });

  it.each([UNIT_QUIRK_IDS.DISTRACTING, UNIT_QUIRK_IDS.LOW_PROFILE])(
    'returns nothing for the target quirk %s',
    (quirk) => {
      const mods = calculateAttackerQuirkModifiers(
        baseAttacker,
        { ...baseTarget, unitQuirks: [quirk] },
        RangeBracket.Short,
      );
      expect(mods).toEqual([]);
    },
  );
});
