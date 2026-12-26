/**
 * The whole battle screen renders again after each camera change, because it
 * keeps the map's controls. That must not lay the unit names out twice.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, MovementType } from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

import type { GameplayLayoutProps } from '../GameplayLayout.types';

import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

type Layout = Parameters<
  typeof import('../tabletop/labelLayout').layoutTabletopScene
>;
const mockLayouts: Layout[] = [];
jest.mock('../tabletop/labelLayout', () => {
  const actual = jest.requireActual<typeof import('../tabletop/labelLayout')>(
    '../tabletop/labelLayout',
  );
  return {
    ...actual,
    layoutTabletopScene: (...args: Layout) => {
      mockLayouts.push(args);
      return actual.layoutTabletopScene(...args);
    },
  };
});

it('lays the names out once per camera change with a route drafted', () => {
  jest
    .spyOn(SVGElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ left: 0, top: 0, width: 390, height: 600 } as DOMRect);
  const base = createDemoSession();
  const session = {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.Movement,
      sequencedTurns: true as const,
    },
  };
  useGameplayStore.setState({ session });
  const start = session.currentState.units['unit-player-1'].position;
  // Two legs, so that zooming out far enough hides the price of the first.
  const legs = [1, 2].map((n) => {
    const to = { q: start.q + n, r: start.r };
    return {
      from: { hex: { q: to.q - 1, r: to.r }, facingChange: 0 },
      to: { hex: to, facingChange: 0 },
      path: [to],
      mpCost: 1,
    };
  });
  const movement: ReturnType<
    NonNullable<GameplayLayoutProps['resolveMovementHover']>
  > = {
    movementRange: hexesInRange(start, 6)
      .filter((hex) => hexDistance(hex, start) > 0)
      .map((hex) => ({
        hex,
        mpCost: hexDistance(hex, start),
        reachable: true,
        movementType:
          hexDistance(hex, start) > 4 ? MovementType.Run : MovementType.Walk,
      })),
    hoverMovementInfo: undefined,
    highlightPath: [],
    hoverMpCost: undefined,
    hoverUnreachable: false,
  };
  const weapons = {};
  const resolve = () => movement;
  render(
    <GameplayLayout
      session={session}
      selectedUnitId="unit-player-1"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn
      unitWeapons={weapons}
      resolveMovementHover={resolve}
      interactiveSession={createInteractiveSessionStub(session)}
      intentComposer={{
        composerActive: true,
        composedLegs: legs,
        lastWaypointHex: legs[1].to.hex,
        budgetOptions: [],
        onPopLastWaypoint: jest.fn(),
        onFacingSelect: jest.fn(),
      }}
    />,
  );
  expect(screen.getAllByTestId('movement-band-mark')).not.toHaveLength(0);
  expect(screen.getAllByTestId('tabletop-label')).not.toHaveLength(0);
  const camera = () =>
    screen.getByTestId('map-viewport-sizer').getAttribute('viewBox');
  for (const key of [...'dw', ...'-'.repeat(16), ...'++a']) {
    const from = camera();
    const before = mockLayouts.length;
    act(() => {
      fireEvent.keyDown(document.body, { key });
    });
    expect(camera()).not.toBe(from);
    expect([key, mockLayouts.length - before]).toEqual([key, 1]);
  }
});
