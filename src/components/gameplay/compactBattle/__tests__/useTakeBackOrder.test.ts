import type { IIntentItem } from '@/types/gameplay';

import { draftSteps } from '../useTakeBackOrder';

type Posture = Extract<IIntentItem, { kind: 'posture' }>;
const posture = (action: Posture['action']): Posture => ({
  kind: 'posture',
  action,
  mpCost: 2,
});
/** The draft keeps every hex of the route in one item. */
const route = (hexes: number) =>
  ({
    kind: 'locomotion',
    legs: Array.from({ length: hexes }, (_, r) => ({ hex: { q: 0, r } })),
  }) as unknown as IIntentItem;

/** The steps after each of these drafts came in turn. */
const after = (...drafts: readonly (readonly IIntentItem[])[]) =>
  drafts.reduce<ReturnType<typeof draftSteps>>(draftSteps, []);

describe('draftSteps', () => {
  const hull = posture('HULL_DOWN');

  it('keeps a hex added after a posture as the newest, and undoes in that order', () => {
    const drafts = [[route(1)], [route(1), hull], [route(2), hull]] as const;
    expect(after(...drafts)).toEqual(['hex', hull, 'hex']);
    expect(after(...drafts, [route(1), hull])).toEqual(['hex', hull]);
    expect(after(...drafts, [route(1), hull], [route(1)])).toEqual(['hex']);
    expect(after(...drafts, [route(1), hull], [route(1)], [])).toEqual([]);
  });

  it('counts every hex of a route drafted at once', () => {
    expect(after([route(3)])).toEqual(['hex', 'hex', 'hex']);
  });

  it('holds a turn in place once, until it is gone or becomes a route', () => {
    expect(after([route(0)])).toEqual(['turn']);
    // Turned further: still one order.
    expect(after([route(0)], [route(0)])).toEqual(['turn']);
    expect(after([route(0)], [])).toEqual([]);
    expect(after([route(0)], [route(1)])).toEqual(['hex']);
  });

  it('drops a removed posture from the middle and keeps the others in order', () => {
    const evade = posture('EVADE');
    expect(
      after(
        [hull],
        [hull, route(1)],
        [hull, route(1), evade],
        [route(1), evade],
      ),
    ).toEqual(['hex', evade]);
  });

  it('puts a posture given again after the hexes that came between', () => {
    const again = posture('HULL_DOWN');
    expect(
      after([hull], [hull, route(1)], [route(1)], [again, route(1)]),
    ).toEqual(['hex', again]);
  });

  it('returns the same list while nothing changed', () => {
    const steps = after([route(1), hull]);
    expect(draftSteps(steps, [route(1), hull])).toBe(steps);
  });
});
