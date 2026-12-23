import { plural as validationPlural } from '@/components/customizer/shared/ValidationSummaryRows';
import { plural as rosterPlural } from '@/components/gameplay/soloDesk/roster/soloRosterModel';
import { plural } from '@/utils/formatting/plural';

describe('plural', () => {
  it('is the same function re-exported by its former owners', () => {
    expect(validationPlural).toBe(plural);
    expect(rosterPlural).toBe(plural);
  });
});
