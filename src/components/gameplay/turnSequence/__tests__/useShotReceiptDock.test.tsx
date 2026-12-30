import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IAttackResolvedPayload } from '@/types/gameplay';

import { useShotReceiptDock } from '../useShotReceiptDock';

const shot: IAttackResolvedPayload = {
  attackerId: 'whm',
  targetId: 'blr',
  weaponId: 'ppc',
  roll: 9,
  toHitNumber: 4,
  hit: true,
};

function Receipt({ current }: { current?: IAttackResolvedPayload }) {
  const ref = useShotReceiptDock(current);
  return (
    <div data-battle-root="compact">
      <div data-map-fit-inset data-testid="round" />
      <aside data-map-label-inset data-testid="notice" />
      <svg>
        <g data-token-map-position="0,1" data-testid="unit-token-whm" />
        <g data-token-map-position="0,0" data-testid="unit-token-blr" />
        <g data-testid="reviewed-shot-marker" />
      </svg>
      <div>
        <section ref={ref} data-map-label-inset data-testid="receipt" />
      </div>
    </div>
  );
}

it('keeps a full-width live review between the roll and shooter through paging and expansion', () => {
  let height = 44;
  let shooterY = 414;
  let noticeHeight = 0;
  const size = jest
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      switch (this.dataset.testid) {
        case 'round':
          return new DOMRect(104, 4, 112, 56);
        case 'notice':
          return new DOMRect(104, 206, 112, noticeHeight);
        case 'unit-token-whm':
          return new DOMRect(130, shooterY, 60, 56);
        case 'unit-token-blr':
          return new DOMRect(130, 108, 60, 72);
        case 'reviewed-shot-marker':
          return new DOMRect(121, 184, 78, 22);
        case 'receipt':
          return new DOMRect(
            4,
            472 - height - (parseFloat(this.style.marginBottom) || 0),
            312,
            height,
          );
        default:
          return new DOMRect(4, 4, 312, 560);
      }
    });
  const resize = jest
    .spyOn(globalThis, 'ResizeObserver')
    .mockImplementation(() => ({
      observe: jest.fn(),
      unobserve: jest.fn(),
      disconnect: jest.fn(),
    }));
  try {
    const { rerender } = render(<Receipt current={shot} />);
    const receipt = screen.getByTestId('receipt');
    const measure = () =>
      resize.mock.calls.at(-1)![0]([], resize.mock.results.at(-1)!.value);
    const clear = () => {
      const box = receipt.getBoundingClientRect();
      expect(box.top).toBeGreaterThan(206);
      expect(box.bottom).toBeLessThan(shooterY);
      expect(box.height).toBe(height);
      return box.top;
    };
    const top = clear();
    measure();
    expect(clear()).toBe(top);
    height = 92;
    measure();
    expect(clear()).toBe(top);
    rerender(<Receipt current={{ ...shot, weaponId: 'laser' }} />);
    expect(clear()).toBe(top);
    height = 44;
    measure();
    expect(clear()).toBe(top);
    noticeHeight = 60;
    measure();
    expect(clear()).toBeGreaterThan(266);
    noticeHeight = 0;
    shooterY = 325;
    measure();
    expect(receipt.getBoundingClientRect().top).toBe(428);
    shooterY = 414;
    measure();
    expect(clear()).toBe(top);
    rerender(<Receipt />);
    expect(receipt.getBoundingClientRect().top).toBe(428);
  } finally {
    size.mockRestore();
    resize.mockRestore();
  }
});
