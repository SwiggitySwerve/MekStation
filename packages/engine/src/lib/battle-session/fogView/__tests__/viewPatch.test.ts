import type { FogViewChange } from '@/types/gameplay/FogView';

import { applyViewChanges } from '../viewPatch';
import { AUDIENCES, recordedFold } from './fogBattle.test-helpers';

/** The changes one call at a time, so that no call can reuse its own copies. */
const oneByOne = (view: unknown, changes: readonly FogViewChange[]): unknown =>
  changes.reduce<unknown>(
    (current, change) => applyViewChanges(current, [change]),
    view,
  );

describe('applyViewChanges', () => {
  it.each(AUDIENCES)(
    'gives %s the view of every frame, however many',
    (audience) => {
      const { frames, views } = recordedFold(audience);
      const told: FogViewChange[] = [];
      let single: unknown = {};
      for (const [index, frame] of frames.entries()) {
        const changes = frame?.changes ?? [];
        told.push(...changes);
        single = oneByOne(single, changes);
        if (index % 8 !== 0 && index !== frames.length - 1) continue;
        const text = JSON.stringify(told);
        const view = applyViewChanges({}, told);
        // The text compares the order of the keys too.
        expect(JSON.stringify(view)).toBe(JSON.stringify(single));
        if (views[index]) expect(view).toEqual(views[index]);
        expect(JSON.stringify(told)).toBe(text);
      }
    },
  );

  it('changes neither the view it is given nor a value it was told', () => {
    const view = { units: { a: { armor: 9 }, b: { armor: 9 } }, turn: 1 };
    const unit = { armor: 5, at: { q: 1 } };
    const changes: FogViewChange[] = [
      { at: ['units', 'a'], to: unit },
      { at: ['units', 'c'], to: unit },
      { at: ['units', 'a', 'at', 'q'], to: 2 },
      { at: ['units', 'a', 'armor'], to: 4 },
      { at: ['units', 'c', 'at'], gone: true },
      { at: ['turn'], gone: true },
      { at: ['turn'], to: 2 },
    ];
    const after = applyViewChanges(view, changes) as typeof view;
    expect(after).toEqual({
      units: {
        a: { armor: 4, at: { q: 2 } },
        b: { armor: 9 },
        c: { armor: 5 },
      },
      turn: 2,
    });
    expect(after.units.b).toBe(view.units.b);
    expect(unit).toEqual({ armor: 5, at: { q: 1 } });
    expect(view).toEqual({
      units: { a: { armor: 9 }, b: { armor: 9 } },
      turn: 1,
    });
    // What one call gave is as fixed for the next call.
    applyViewChanges(after, [{ at: ['units', 'a', 'armor'], to: 0 }]);
    expect(after.units.a.armor).toBe(4);
  });

  it('keeps an odd key an ordinary entry and lists whole', () => {
    const changes: FogViewChange[] = [
      { at: ['__proto__', 'x'], to: 1 },
      { at: ['__proto__', 'y'], to: 2 },
      { at: ['list'], to: [1, 2] },
      { at: ['list', '0'], to: 3 },
      { at: ['none'], gone: true },
    ];
    const view = applyViewChanges({}, changes) as object;
    expect(Object.getPrototypeOf(view)).toBe(Object.prototype);
    expect(JSON.stringify(view)).toBe(
      '{"__proto__":{"x":1,"y":2},"list":{"0":3}}',
    );
    expect(JSON.stringify(view)).toBe(JSON.stringify(oneByOne({}, changes)));
  });
});
