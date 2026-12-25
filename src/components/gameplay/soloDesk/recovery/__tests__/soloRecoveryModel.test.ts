/**
 * Recovery wording reads quote figures as sent and never derives new ones.
 */
import {
  groupRecoveryQuotes,
  orderHeading,
  orderResults,
  recoveryActionLabel,
} from '../soloRecoveryModel';
import { careQuote, restQuote, serviceQuote } from './soloRecoveryFixture';

describe('soloRecoveryModel', () => {
  it('groups by category in the server order', () => {
    const second = { ...serviceQuote, id: 'e'.repeat(64) };
    const groups = groupRecoveryQuotes([serviceQuote, careQuote, second]);
    expect(groups.map((g) => g.label)).toEqual(['Service', 'Medical care']);
    expect(groups[0].quotes).toEqual([serviceQuote, second]);
  });

  it.each([
    ['Rest for one day · 1 day', 'Rest', '1 day'],
    ['Rest for 11 days · 11 days', 'Rest', '11 days'],
    [
      'Full service · Atlas AS7-D · 4 days',
      'Full service · Atlas AS7-D',
      '4 days',
    ],
    ['Clinic care for Mira Sato · 9 days', 'Clinic care · Mira Sato', '9 days'],
    [
      'Simulator practice for Mira Sato · 1 day',
      'Simulator practice · Mira Sato',
      '1 day',
    ],
    [
      'Mira Sato · 5 days of practice for Gunnery · 5 days',
      'Practice for Gunnery · Mira Sato',
      '5 days',
    ],
    [
      'Train Rex in Black in Gunnery 4 → 3 · 1 day',
      'Train Gunnery 4 → 3 · Rex in Black',
      '1 day',
    ],
    ['An order from before', 'An order from before', ''],
  ])('writes the order "%s" one way', (description, title, days) => {
    expect(orderHeading(description)).toEqual({ title, days });
  });

  it('gives each thing a maintenance check says its own line', () => {
    expect(
      orderResults([
        '3025-02-01: No technician had time to maintain Dr. No. Maintenance lowered the quality of Dr. No from C to D. A bad maintenance check damaged Dr. No: 1 armor.',
        'Ana treated the wounded.',
      ]),
    ).toEqual([
      { day: '3025-02-01', text: 'No technician had time to maintain Dr. No.' },
      {
        day: '3025-02-01',
        text: 'Maintenance lowered the quality of Dr. No from C to D.',
      },
      {
        day: '3025-02-01',
        text: 'A bad maintenance check damaged Dr. No: 1 armor.',
      },
      { day: undefined, text: 'Ana treated the wounded.' },
    ]);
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
