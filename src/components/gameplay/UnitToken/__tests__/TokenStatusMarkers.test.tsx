import { render } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { TokenStatusMarkers } from '@/components/gameplay/UnitToken/TokenStatusMarkers';
import { HEX_COLORS } from '@/constants/hexMap';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { GameSide } from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));

const mockReducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

function renderMarkers(overrides: Partial<IUnitToken>) {
  const token = {
    unitId: 'u1',
    side: GameSide.Player,
    isDestroyed: false,
    ...overrides,
  } as IUnitToken;
  const { container } = render(
    <svg>
      <TokenStatusMarkers token={token} />
    </svg>,
  );
  return container;
}

describe('TokenStatusMarkers', () => {
  beforeEach(() => mockReducedMotion.mockReturnValue(false));

  it('draws nothing for a standing unit that is not acting', () => {
    const container = renderMarkers({});
    expect(container.querySelector('svg')?.childElementCount).toBe(0);
  });

  it('marks the active unit with a chevron in its side colour', () => {
    const player = renderMarkers({ isActiveUnit: true });
    const marker = player.querySelector(
      '[data-testid="unit-active-marker-u1"]',
    );
    expect(marker?.querySelector('path')).toHaveAttribute(
      'fill',
      HEX_COLORS.playerToken,
    );
    expect(marker?.querySelector('animateTransform')).not.toBeNull();

    const opponent = renderMarkers({
      isActiveUnit: true,
      side: GameSide.Opponent,
    });
    expect(
      opponent.querySelector('[data-testid="unit-active-marker-u1"] path'),
    ).toHaveAttribute('fill', HEX_COLORS.opponentToken);
  });

  it('keeps the chevron but drops the bob under reduced motion', () => {
    mockReducedMotion.mockReturnValue(true);
    const container = renderMarkers({ isActiveUnit: true });
    const marker = container.querySelector(
      '[data-testid="unit-active-marker-u1"]',
    );
    expect(marker?.querySelector('path')).not.toBeNull();
    expect(marker?.querySelector('animateTransform')).toBeNull();
  });

  it('tags a prone unit and lifts the chevron above the tag', () => {
    const container = renderMarkers({ isProne: true, isActiveUnit: true });
    const tag = container.querySelector('[data-testid="unit-prone-tag-u1"]');
    expect(tag).toHaveTextContent('Prone');
    const chevron = container.querySelector(
      '[data-testid="unit-active-marker-u1"] path',
    );
    const tagTop = Number(tag?.querySelector('rect')?.getAttribute('y'));
    const chevronTip = Number(
      chevron?.getAttribute('d')?.match(/L 0 (-?[\d.]+)/)?.[1],
    );
    expect(chevronTip).toBeLessThan(tagTop);
  });

  it('draws no status on a destroyed unit', () => {
    const container = renderMarkers({
      isDestroyed: true,
      isProne: true,
      isActiveUnit: true,
    });
    expect(container.querySelector('svg')?.childElementCount).toBe(0);
  });
});
