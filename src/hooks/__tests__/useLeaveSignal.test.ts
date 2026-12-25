import { renderHook } from '@testing-library/react';

import { useLeaveSignal } from '../useLeaveSignal';

it('stops the running work for the next one, another subject and leaving', () => {
  const { result, rerender, unmount } = renderHook(
    ({ subject }) => useLeaveSignal(subject),
    { initialProps: { subject: 'first' } },
  );
  const one = result.current();
  const two = result.current();
  expect([one.aborted, two.aborted]).toEqual([true, false]);

  rerender({ subject: 'first' });
  expect(two.aborted).toBe(false);
  rerender({ subject: 'second' });
  expect(two.aborted).toBe(true);

  const three = result.current();
  unmount();
  expect(three.aborted).toBe(true);
});
