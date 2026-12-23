import { plural as validationPlural } from '@/components/customizer/shared/ValidationSummaryRows';
import { plural as rosterPlural } from '@/components/gameplay/soloDesk/roster/soloRosterModel';
import { plural } from '@/utils/formatting/plural';

describe('plural', () => {
  it('keeps the noun singular only for a count of exactly 1', () => {
    expect(plural(0, 'unit')).toBe('0 units');
    expect(plural(1, 'unit')).toBe('1 unit');
    expect(plural(2, 'Force')).toBe('2 Forces');
    expect(plural(1.5, 'day')).toBe('1.5 days');
  });

  it('uses an irregular plural form when one is given', () => {
    expect(plural(0, 'hex', 'hexes')).toBe('0 hexes');
    expect(plural(1, 'hex', 'hexes')).toBe('1 hex');
    expect(plural(2, 'hex', 'hexes')).toBe('2 hexes');
  });

  it('is the same function re-exported by its former owners', () => {
    expect(validationPlural).toBe(plural);
    expect(rosterPlural).toBe(plural);
  });
});
