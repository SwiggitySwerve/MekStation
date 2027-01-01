import { act, renderHook } from '@testing-library/react';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import { useMapInteraction } from '../useMapInteraction';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;

const pause = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

it('keeps the same Reset View when what it frames changes', () => {
  const { result, rerender } = renderHook(
    ({ key, framing }: { key: string; framing: 'adaptive' | 'fixed' }) =>
      useMapInteraction(
        hexagonOf(5),
        'tabletop',
        undefined,
        undefined,
        undefined,
        {
          defaultFrameKey: key,
          framing,
        },
      ),
    { initialProps: { key: 'a', framing: 'adaptive' } },
  );
  const first = result.current.resetView;
  rerender({ key: 'b', framing: 'adaptive' });
  rerender({ key: 'b', framing: 'fixed' });
  expect(result.current.resetView).toBe(first);
});

// A renewed callback holds the render it came from, and that one the render
// before it: a long battle kept every redraw of its map.
it('lets go of earlier renders', async () => {
  const renders: WeakRef<object>[] = [];
  const { rerender } = renderHook(
    ({ n }: { n: number }) => {
      const ready = () => void n;
      renders.push(new WeakRef(ready));
      return useMapInteraction(
        hexagonOf(5),
        'tabletop',
        undefined,
        undefined,
        ready,
        {
          defaultFrameKey: String(n >> 1),
          framing: (n + 1) & 2 ? 'fixed' : 'adaptive',
        },
      );
    },
    { initialProps: { n: 0 } },
  );
  for (let n = 1; n <= 40; n++) rerender({ n });
  await pause();
  collect();
  await pause();
  collect();
  expect(renders.filter((ref) => ref.deref()).length).toBeLessThan(8);
});
