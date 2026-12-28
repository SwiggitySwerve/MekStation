import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import { Facing } from '@/types/gameplay';

import { getFacingName } from '../unitPosition';

describe('getFacingName', () => {
  it('should return correct names for all facings', () => {
    expect(getFacingName(Facing.North)).toBe('North');
    expect(getFacingName(Facing.Northeast)).toBe('Northeast');
    expect(getFacingName(Facing.Southeast)).toBe('Southeast');
    expect(getFacingName(Facing.South)).toBe('South');
    expect(getFacingName(Facing.Southwest)).toBe('Southwest');
    expect(getFacingName(Facing.Northwest)).toBe('Northwest');
  });
});

describe('HEX6_LABELS', () => {
  it('should return correct abbreviations for all facings', () => {
    expect(HEX6_LABELS[Facing.North]).toBe('N');
    expect(HEX6_LABELS[Facing.Northeast]).toBe('NE');
    expect(HEX6_LABELS[Facing.Southeast]).toBe('SE');
    expect(HEX6_LABELS[Facing.South]).toBe('S');
    expect(HEX6_LABELS[Facing.Southwest]).toBe('SW');
    expect(HEX6_LABELS[Facing.Northwest]).toBe('NW');
  });
});
