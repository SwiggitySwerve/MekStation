import { plural as rosterPlural } from '@/components/gameplay/soloDesk/roster/soloRosterModel';
import { plural } from '@/utils/formatting/plural';

describe('plural', () => {
  it('is the same function the solo roster model re-exports', () => {
    expect(rosterPlural).toBe(plural);
  });
});
