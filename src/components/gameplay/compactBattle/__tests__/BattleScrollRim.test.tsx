import { render } from '@testing-library/react';
import React from 'react';

import { BattleScrollRim } from '../BattleScrollRim';

it('ends a variable height list before a partial action and restores the space when it fits', () => {
  const previous = window.ResizeObserver;
  let resize!: () => void;
  window.ResizeObserver = class {
    constructor(onResize: () => void) {
      resize = onResize;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    const { container } = render(
      <div data-battle-window="round">
        <BattleScrollRim className="rim" />
        <div data-battle-scroll="">
          <div data-whole-actions="">
            <details>
              <summary>Remembered Devices</summary>
            </details>
          </div>
        </div>
      </div>,
    );
    const frame = container.firstElementChild as HTMLElement;
    const list = frame.lastElementChild as HTMLElement;
    const action = list.querySelector('summary')!;
    const trim = () => frame.style.getPropertyValue('--row-trim');
    const box = (top: number, height: number) =>
      ({ top, height, bottom: top + height }) as DOMRect;
    Object.defineProperties(list, {
      clientHeight: { value: 143 },
      scrollHeight: { value: 400 },
    });
    list.getBoundingClientRect = () => box(52, 143.5);
    action.getBoundingClientRect = () => box(181, 44);
    resize();
    expect(trim()).toBe('14.5px');

    // The shorter list triggers the next observation. Scrolling through
    // it must not move the window or progressively remove more rows.
    list.getBoundingClientRect = () => box(52, 129);
    list.scrollTop = 30;
    action.getBoundingClientRect = () => box(151, 44);
    resize();
    expect(trim()).toBe('14.5px');
    list.getBoundingClientRect = () => box(52, 180);
    resize();
    expect(trim()).toBe('');
  } finally {
    window.ResizeObserver = previous;
  }
});
