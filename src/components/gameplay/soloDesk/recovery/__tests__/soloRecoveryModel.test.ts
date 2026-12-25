/**
 * Recovery wording reads quote figures as sent and never derives new ones.
 */
import { groupRecoveryQuotes, recoveryActionLabel } from '../soloRecoveryModel';
import { careQuote, restQuote, serviceQuote } from './soloRecoveryFixture';

describe('soloRecoveryModel', () => {
  it('groups by category in the server order', () => {
    const second = { ...serviceQuote, id: 'e'.repeat(64) };
    const groups = groupRecoveryQuotes([serviceQuote, careQuote, second]);
    expect(groups.map((g) => g.label)).toEqual(['Service', 'Medical care']);
    expect(groups[0].quotes).toEqual([serviceQuote, second]);
  });

  it('names money and time on the confirm action', () => {
    expect(recoveryActionLabel(serviceQuote)).toBe(
      'Pay 18,500 C-bills and spend 3 days',
    );
    expect(recoveryActionLabel({ ...serviceQuote, days: 0 })).toBe(
      'Pay 18,500 C-bills',
    );
    expect(recoveryActionLabel(restQuote)).toBe('Spend 1 day');
    expect(
      recoveryActionLabel({
        ...restQuote,
        kind: 'train',
        cost: 1000,
        training: { skill: 'Piloting', xpCost: 8 },
      }),
    ).toBe('Spend 1,000 C-bills, 8 XP and 1 day');
    expect(recoveryActionLabel({ ...restQuote, days: 0 })).toBe(
      'Confirm order',
    );
  });
});
