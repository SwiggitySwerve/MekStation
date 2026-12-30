import '@testing-library/jest-dom';
import { act, render } from '@testing-library/react';

import { RemainingPoints } from '../RemainingPoints';

const flashing = (container: HTMLElement) =>
  container.querySelector('[data-flashing]') !== null;

describe('RemainingPoints', () => {
  it.each([
    [34, 34, '34', 'text-tactical-text'],
    [0, 0, '0', 'text-tactical-text'],
    [31, 34, '31/34', 'text-tactical-primary'],
    [22, 32, '22/32', 'text-tactical-primary'],
    [16, 32, '16/32', 'text-tactical-warning'],
    [8, 32, '8/32', 'text-tactical-danger'],
    [0, 32, '0/32', 'text-tactical-danger'],
  ])('shows %i of %i as "%s" in %s', (current, max, text, tone) => {
    const { container } = render(
      <RemainingPoints current={current} max={max} />,
    );
    expect(container).toHaveTextContent(new RegExp(`^${text}$`));
    expect(container.firstChild).toHaveClass(tone);
  });

  describe('flash', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('waits its delay after a hit, flashes 400 ms, and keeps the number', () => {
      const at = (flashCount: number) => (
        <RemainingPoints
          current={8}
          max={21}
          flashCount={flashCount}
          flashDelayMs={400}
        />
      );
      const { container, rerender } = render(at(1));
      act(() => jest.advanceTimersByTime(1000));
      expect(flashing(container)).toBe(false);

      rerender(at(2));
      act(() => jest.advanceTimersByTime(399));
      expect(flashing(container)).toBe(false);
      act(() => jest.advanceTimersByTime(1));
      expect(flashing(container)).toBe(true);
      expect(container).toHaveTextContent(/^8\/21$/);
      act(() => jest.advanceTimersByTime(400));
      expect(flashing(container)).toBe(false);
    });

    it('stops at once when the hit is undone', () => {
      const at = (flashCount: number) => (
        <RemainingPoints current={8} max={21} flashCount={flashCount} />
      );
      const { container, rerender } = render(at(0));
      rerender(at(1));
      act(() => jest.advanceTimersByTime(100));
      expect(flashing(container)).toBe(true);
      rerender(at(0));
      act(() => jest.advanceTimersByTime(1000));
      expect(flashing(container)).toBe(false);
    });
  });
});
