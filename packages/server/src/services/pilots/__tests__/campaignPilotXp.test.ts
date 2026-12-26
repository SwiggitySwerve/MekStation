/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import type { ICampaignXpPayment } from '@/lib/campaign/authority/campaignCutoverMarker';

import {
  appendPilotPayment,
  reclaimablePilotXp,
  UncertainPilotCredit,
} from '../campaignPilotXp';

it('returns exactly the removed, unspent campaign points for every interleaving of six earnings', () => {
  for (let pattern = 0; pattern < 64; pattern++) {
    const points: number[] = [];
    let payments: readonly ICampaignXpPayment[] = [];
    for (let i = 0; i < 6; i++) {
      if (!(pattern & (1 << i))) continue;
      const from = points.length;
      points.push(i);
      payments = appendPilotPayment(payments, {
        from,
        to: from + 1,
        lifetime: i,
      });
    }
    for (let spent = 0; spent <= 6; spent++) {
      for (let kept = 0; kept <= points.length; kept++) {
        const remaining = points.slice(kept).filter((point) => point >= spent);
        expect(
          reclaimablePilotXp(
            6 - spent,
            6,
            points.length,
            kept,
            undefined,
            payments,
          ),
        ).toBe(remaining.length);
      }
    }
  }
});

it('compacts adjacent payments and replaces the part replayed after a correction', () => {
  const old = appendPilotPayment([{ from: 0, to: 1, lifetime: 100 }], {
    from: 1,
    to: 4,
    lifetime: 101,
  });
  expect(old).toEqual([{ from: 0, to: 4, lifetime: 100 }]);
  const next = appendPilotPayment(old, { from: 2, to: 5, lifetime: 110 });
  expect(next).toEqual([
    { from: 0, to: 2, lifetime: 100 },
    { from: 2, to: 5, lifetime: 110 },
  ]);
  expect(reclaimablePilotXp(2, 113, 5, 0, undefined, next)).toBe(2);
});

it.each([
  [
    { from: 0, to: 1, lifetime: 200 },
    { from: 1, to: 2, lifetime: 200 },
  ],
  [{ from: 0, to: 2, lifetime: 201 }],
  [
    { from: 0, to: 1, lifetime: 198 },
    { from: 0, to: 2, lifetime: 199 },
  ],
])('withholds a debit when payment evidence conflicts (%#)', (...payments) => {
  expect(() => reclaimablePilotXp(3, 201, 2, 0, undefined, payments)).toThrow(
    UncertainPilotCredit,
  );
});
