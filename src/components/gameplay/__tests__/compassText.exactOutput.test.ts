/**
 * Exact text for every hex6 compass surface, including invalid facings, so
 * the six abbreviations can have one owner without changing any output.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { IUnitToken } from '@/types/gameplay';

import { FACING_LABELS } from '@/components/gameplay/FacingPicker.model';
import { tabletopLabelAccessibleName } from '@/components/gameplay/tabletop/TabletopLabels';
import {
  CARDINAL8_LABELS,
  facingLabel,
  HEX6_LABELS,
} from '@/lib/gameplay/facingRules';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import {
  getFacingAbbreviation,
  getFacingName,
} from '@/utils/gameplay/unitPosition';

const VALID = [0, 1, 2, 3, 4, 5] as const;
const INVALID = [6, 7, -1, 1.5, Number.NaN, undefined] as const;
const ALL = [...VALID, ...INVALID] as unknown as Facing[];

function token(facing: Facing, isDestroyed = false): IUnitToken {
  return {
    unitType: TokenUnitType.Mech,
    unitId: 'u',
    name: 'Wasp WSP-1A',
    designation: 'WSP-1A',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing,
    isSelected: false,
    isValidTarget: false,
    isDestroyed,
  };
}

const NAME = {
  full: 'Wasp',
  short: 'Wasp',
  accessible: 'Wasp WSP-1A',
  ordinal: null,
};

describe('hex6 compass text exact output', () => {
  it('HEX6_LABELS and CARDINAL8_LABELS keep their exact arrays', () => {
    expect(HEX6_LABELS).toEqual(['N', 'NE', 'SE', 'S', 'SW', 'NW']);
    expect(CARDINAL8_LABELS).toEqual([
      'N',
      'NE',
      'E',
      'SE',
      'S',
      'SW',
      'W',
      'NW',
    ]);
  });

  it('FACING_LABELS keeps its exact record', () => {
    expect(FACING_LABELS).toEqual({
      0: 'N',
      1: 'NE',
      2: 'SE',
      3: 'S',
      4: 'SW',
      5: 'NW',
    });
    expect(Object.keys(FACING_LABELS)).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(ALL.map((f) => FACING_LABELS[f])).toEqual([
      'N',
      'NE',
      'SE',
      'S',
      'SW',
      'NW',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('getFacingAbbreviation and getFacingName keep exact text and undefined fallbacks', () => {
    expect(ALL.map(getFacingAbbreviation)).toEqual([
      'N',
      'NE',
      'SE',
      'S',
      'SW',
      'NW',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(ALL.map(getFacingName)).toEqual([
      'North',
      'Northeast',
      'Southeast',
      'South',
      'Southwest',
      'Northwest',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('facingLabel keeps hex6 modulo, cardinal8 and none fallbacks', () => {
    const nums = [0, 1, 2, 3, 4, 5, 6, 7, 8, -1, 1.5, Number.NaN];
    expect(nums.map((f) => facingLabel(TokenUnitType.Mech, f))).toEqual([
      'N',
      'NE',
      'SE',
      'S',
      'SW',
      'NW',
      'N',
      'NE',
      'SE',
      'N',
      'N',
      'N',
    ]);
    expect(nums.map((f) => facingLabel(TokenUnitType.Vehicle, f))).toEqual([
      'N',
      'NE',
      'E',
      'SE',
      'S',
      'SW',
      'W',
      'NW',
      'N',
      'N',
      'N',
      'N',
    ]);
    expect(facingLabel(TokenUnitType.Infantry, 2)).toBe('');
  });

  it('tabletop accessible names keep every heading, unknown and destroyed text', () => {
    expect(ALL.map((f) => tabletopLabelAccessibleName(token(f), NAME))).toEqual(
      [
        'Wasp WSP-1A, allied, facing north',
        'Wasp WSP-1A, allied, facing northeast',
        'Wasp WSP-1A, allied, facing southeast',
        'Wasp WSP-1A, allied, facing south',
        'Wasp WSP-1A, allied, facing southwest',
        'Wasp WSP-1A, allied, facing northwest',
        'Wasp WSP-1A, allied, facing unknown',
        'Wasp WSP-1A, allied, facing unknown',
        'Wasp WSP-1A, allied, facing unknown',
        'Wasp WSP-1A, allied, facing unknown',
        'Wasp WSP-1A, allied, facing unknown',
        'Wasp WSP-1A, allied, facing unknown',
      ],
    );
    expect(
      tabletopLabelAccessibleName(token(Facing.South, true), NAME, true),
    ).toBe('Wasp WSP-1A, allied, destroyed, chosen target');
  });
});
