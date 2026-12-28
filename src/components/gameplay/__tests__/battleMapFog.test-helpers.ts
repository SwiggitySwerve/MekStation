/** Fixtures the battle-map fog suites share. */
import { act, renderHook } from '@testing-library/react';

import type { IGameEvent, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { useGameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import { noopInteraction } from '@/components/gameplay/GameplayLayout.sections';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

/** Builds opposing 'Mech tokens standing on `liveHex` unless overridden. */
export function fogMechTokenAt(liveHex: IHexCoordinate) {
  return (unitId: string, overrides: Partial<IUnitToken> = {}): IUnitToken =>
    ({
      unitId,
      name: unitId,
      side: GameSide.Opponent,
      position: liveHex,
      facing: Facing.Southwest,
      isSelected: false,
      isValidTarget: false,
      isDestroyed: false,
      designation: unitId.toUpperCase(),
      unitType: TokenUnitType.Mech,
      ...overrides,
    }) as IUnitToken;
}

/** Builds events numbered from 1, one count per factory. */
export function fogEventFactory() {
  let sequence = 0;
  return (
    id: string,
    type: GameEventType,
    payload: Record<string, unknown>,
    actorId?: string,
  ): IGameEvent => {
    sequence += 1;
    return {
      id,
      gameId: 'game',
      sequence,
      timestamp: '2026-12-09T00:00:00.000Z',
      type,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      ...(actorId ? { actorId } : {}),
      payload,
    } as unknown as IGameEvent;
  };
}

/** Fake timers and an empty animation queue around each test in scope. */
export function registerFogAnimationReset(): void {
  beforeEach(() => {
    jest.useFakeTimers();
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  afterEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
    jest.useRealTimers();
  });
}

/** Mounts the layout controls; `tokens` is read on every render. */
export function renderFogControls(
  tokens: () => readonly IUnitToken[],
  selectedUnitId: string | null,
) {
  const centerOn = jest.fn();
  const onUnitSelect = jest.fn();
  const hook = renderHook(() =>
    useGameplayLayoutControls({
      tokens: tokens(),
      selectedUnitId,
      mapInteraction: { ...noopInteraction, centerOn },
      onUnitSelect,
    }),
  );
  return { centerOn, onUnitSelect, hook };
}
