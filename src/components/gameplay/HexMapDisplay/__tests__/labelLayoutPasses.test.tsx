/**
 * How often one camera change lays the unit names out again. The search is
 * the dearest part of a phone frame, so a second pass or a pass on every
 * frame of an ease is a stutter even when each result is right.
 */
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import type { IMechToken, IMovementRangeHex } from '@/types/gameplay';

import { buildMovementBands } from '@/lib/battle-session/planning/movementBands';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

import type { MapInteractionState } from '../useMapInteraction';

import { MovementBands } from '../../turnSequence/MovementBandsLayer';
import { HexMapDisplay } from '../HexMapDisplay';
import { CENTER_EASE_MS } from '../useMapInteraction.constants';

type Layout = Parameters<
  typeof import('@/components/gameplay/tabletop/labelLayout').layoutTabletopScene
>;
const mockLayouts: Layout[] = [];
jest.mock('@/components/gameplay/tabletop/labelLayout', () => {
  const actual = jest.requireActual<
    typeof import('@/components/gameplay/tabletop/labelLayout')
  >('@/components/gameplay/tabletop/labelLayout');
  return {
    ...actual,
    layoutTabletopScene: (...args: Layout) => {
      mockLayouts.push(args);
      return actual.layoutTabletopScene(...args);
    },
  };
});

let mockMarkSearches = 0;
jest.mock('@/components/gameplay/turnSequence/movementBandMarks', () => {
  const actual = jest.requireActual<
    typeof import('@/components/gameplay/turnSequence/movementBandMarks')
  >('@/components/gameplay/turnSequence/movementBandMarks');
  return {
    ...actual,
    placeThresholdMarks: (
      ...args: Parameters<typeof actual.placeThresholdMarks>
    ) => {
      mockMarkSearches += 1;
      return actual.placeThresholdMarks(...args);
    },
  };
});

const origin = { q: 0, r: 2 };
const mech = (
  unitId: string,
  name: string,
  position: { q: number; r: number },
  side: GameSide,
): IMechToken => ({
  unitId,
  name,
  position,
  side,
  designation: name,
  unitType: TokenUnitType.Mech,
  weightClass: WeightClass.MEDIUM,
  facing: Facing.North,
  isSelected: unitId === 'a',
  isValidTarget: false,
  isDestroyed: false,
});
const tokens = [
  mech('a', 'Locust', origin, GameSide.Player),
  mech('b', 'Atlas', { q: 1, r: 2 }, GameSide.Player),
  mech('c', 'Marauder', { q: -1, r: -3 }, GameSide.Opponent),
];
// Running past four hexes, so the board carries evasion marks to avoid.
const range: readonly IMovementRangeHex[] = hexesInRange(origin, 6)
  .filter((hex) => hexDistance(hex, origin) > 0)
  .filter((hex) => hexDistance(hex, { q: 0, r: 0 }) <= 6)
  .map((hex) => {
    const mpCost = hexDistance(hex, origin);
    return {
      hex,
      mpCost,
      reachable: true,
      movementType: mpCost > 4 ? MovementType.Run : MovementType.Walk,
    };
  });
const bands = buildMovementBands(range, origin);

describe('label layouts per camera change', () => {
  let latest: MapInteractionState | null = null;
  const map = (): MapInteractionState => {
    if (!latest) throw new Error('no interaction yet');
    return latest;
  };
  const plates = (): readonly string[] =>
    screen.getAllByTestId('tabletop-label').map((plate) => plate.outerHTML);
  const during = (change: () => void): number => {
    const before = mockLayouts.length;
    act(change);
    return mockLayouts.length - before;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest
      .spyOn(SVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 0, width: 390, height: 600 } as DOMRect);
    render(
      <HexMapDisplay
        mapId="label-passes"
        radius={6}
        tokens={tokens}
        selectedHex={null}
        projectionMode="tabletop"
        movementRange={range}
        movementBands={bands}
        svgOverlayChildren={<MovementBands cells={bands} />}
        onInteractionReady={(next) => {
          latest = next;
        }}
      />,
    );
    expect(screen.getAllByTestId('movement-band-mark')).not.toHaveLength(0);
    act(() => map().zoomTo(1.6));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('lays the names and the marks out once for a pan and once for a zoom', () => {
    mockMarkSearches = 0;
    for (let i = 0; i < 3; i += 1)
      expect(during(() => map().panBy(-37, 23))).toBe(1);
    expect(during(() => map().zoomTo(1.9))).toBe(1);
    expect(mockMarkSearches).toBe(4);
  });

  it('keeps the names off the evasion marks of the same camera', () => {
    act(() => map().panBy(-37, 23));
    const { keepouts } = mockLayouts.at(-1)![1];
    const scale = mockLayouts.at(-1)![1].scale;
    const drawn = screen
      .getAllByTestId('movement-band-mark')
      .map((mark) => Number(mark.querySelector('rect')!.getAttribute('width')));
    for (const width of drawn)
      expect(
        keepouts!.some(
          (k) => k.width > width * scale && k.width < width * scale + 6,
        ),
      ).toBe(true);
  });

  it('holds the names while the camera eases and settles them once', () => {
    act(() => map().panBy(60, 90));
    const held = plates();
    const start = map().pan;
    expect(during(() => map().centerOn({ q: 5, r: 1 }))).toBe(0);
    let frames = 0;
    let moved = 0;
    for (let t = 16; t < CENTER_EASE_MS; t += 16) {
      moved += during(() => jest.advanceTimersByTime(16));
      expect(plates()).toEqual(held);
      frames += 1;
    }
    expect(frames).toBeGreaterThan(10);
    expect(moved).toBe(0);
    // The board was redrawn on the way, past its overscan.
    expect(map().pan).not.toEqual(start);
    expect(during(() => jest.advanceTimersByTime(64))).toBe(1);
    const rest = mockLayouts.at(-1)![1].viewport!;
    expect(
      during(() => map().centerOn({ q: 5, r: 1 }, { animate: false })),
    ).toBeLessThanOrEqual(1);
    expect(mockLayouts.at(-1)![1].viewport).toEqual(rest);
  });
});
