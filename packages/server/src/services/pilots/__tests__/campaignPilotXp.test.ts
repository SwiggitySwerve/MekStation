/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import type { ICampaignXpPayment } from '@/lib/campaign/authority/campaignCutoverMarker';

import {
  appendPilotPayment,
  planPilotXpReversal,
  reversedXp,
  UncertainPilotCredit,
} from '../campaignPilotXp';

function reclaimablePilotXp(...args: Parameters<typeof planPilotXpReversal>) {
  return reversedXp(planPilotXpReversal(...args));
}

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

it('locates each payment after interleaved removals and a fresh award at a reused position', () => {
  // A B A B A. Remove both unspent A awards, then award A another point.
  const a = [0, 2, 4].map((lifetime, from) => ({
    from,
    to: from + 1,
    lifetime,
  }));
  const b = [1, 3].map((lifetime, from) => ({ from, to: from + 1, lifetime }));
  const removed = planPilotXpReversal(4, 5, 3, 0, undefined, a);
  expect(removed).toEqual([
    { from: 4, to: 5 },
    { from: 2, to: 3 },
  ]);
  const history = [{ revision: 1, ranges: removed }];
  const fresh = appendPilotPayment(a, {
    from: 1,
    to: 2,
    lifetime: 3,
    reversal: 1,
  });
  expect(planPilotXpReversal(1, 4, 2, 0, undefined, b, history)).toEqual([]);
  const second = planPilotXpReversal(3, 4, 2, 0, undefined, b, history);
  expect(second).toEqual([
    { from: 2, to: 3 },
    { from: 1, to: 2 },
  ]);
  expect(
    planPilotXpReversal(1, 2, 2, 0, undefined, fresh, [
      ...history,
      { revision: 3, ranges: second },
    ]),
  ).toEqual([{ from: 1, to: 2 }]);
});

it('rejects a second claim to an already reversed award', () => {
  expect(() =>
    planPilotXpReversal(
      1,
      1,
      1,
      0,
      undefined,
      [{ from: 0, to: 1, lifetime: 0 }],
      [{ revision: 2, ranges: [{ from: 0, to: 1 }] }],
    ),
  ).toThrow(UncertainPilotCredit);
});
