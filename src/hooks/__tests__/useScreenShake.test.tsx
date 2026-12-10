import { act, renderHook } from '@testing-library/react';

import type {
  IDamageAppliedPayload,
  IGameEvent,
  IUnitToken,
} from '@/types/gameplay';

import {
  SCREEN_SHAKE_DURATION_MS,
  screenShakeIntensityForDamage,
  useScreenShake,
} from '@/hooks/useScreenShake';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

// The damaged unit `u1` as a token the viewer can see.
const VISIBLE_U1: readonly IUnitToken[] = [
  {
    unitId: 'u1',
    name: 'u1',
    side: GameSide.Opponent,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'U1',
    unitType: TokenUnitType.Mech,
  },
];

function buildDamageEvent(
  id: string,
  payload: IDamageAppliedPayload,
  sequence = 1,
): IGameEvent {
  return {
    id,
    gameId: 'g1',
    sequence,
    timestamp: `2026-01-01T00:00:0${sequence}.000Z`,
    type: GameEventType.DamageApplied,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload,
  };
}

function damagePayload(
  overrides: Partial<IDamageAppliedPayload> = {},
): IDamageAppliedPayload {
  return {
    unitId: 'u1',
    location: 'center_torso',
    damage: 12,
    armorRemaining: 8,
    structureRemaining: 12,
    locationDestroyed: false,
    ...overrides,
  };
}

describe('useScreenShake', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('scales heavy-hit damage linearly and clamps at 8px', () => {
    expect(screenShakeIntensityForDamage(9)).toBe(0);
    expect(screenShakeIntensityForDamage(10)).toBe(4);
    expect(screenShakeIntensityForDamage(15)).toBe(6);
    expect(screenShakeIntensityForDamage(20)).toBe(8);
    expect(screenShakeIntensityForDamage(25)).toBe(8);
  });

  it('sets no transform at rest and a transform only while shaking', () => {
    // A rest transform (even a zero translate3d) keeps the map container on
    // its own compositor layer for the whole game (W2.7-shakepromote).
    const { result } = renderHook(() =>
      useScreenShake({ prefersReducedMotion: false, random: () => 1 }),
    );

    expect(result.current.style).not.toHaveProperty('transform');
    expect(result.current.transform).toBe('none');

    act(() => {
      result.current.shake(8, SCREEN_SHAKE_DURATION_MS);
    });

    expect(result.current.style.transform).toBe('translate3d(8px, 8px, 0)');

    act(() => {
      jest.advanceTimersByTime(SCREEN_SHAKE_DURATION_MS);
    });

    expect(result.current.style).not.toHaveProperty('transform');
    expect(result.current.transform).toBe('none');
  });

  it('subscribes to explicit DamageApplied event arrays', () => {
    const events: readonly IGameEvent[] = [
      buildDamageEvent('d1', damagePayload({ damage: 20 })),
    ];

    const { result } = renderHook(() =>
      useScreenShake({
        events,
        tokens: VISIBLE_U1,
        prefersReducedMotion: false,
        random: () => 1,
      }),
    );

    expect(result.current.transform).toBe('translate3d(8px, 8px, 0)');
    expect(result.current.style.transform).toBe('translate3d(8px, 8px, 0)');
    expect(result.current.liveMessage).toBe('heavy hit');
    expect(result.current.isShaking).toBe(true);

    act(() => {
      jest.advanceTimersByTime(SCREEN_SHAKE_DURATION_MS);
    });

    expect(result.current.transform).toBe('none');
    expect(result.current.liveMessage).toBe('');
    expect(result.current.isShaking).toBe(false);
  });

  it('ignores DamageApplied events below the heavy-hit threshold', () => {
    const events: readonly IGameEvent[] = [
      buildDamageEvent('d-small', damagePayload({ damage: 6 })),
    ];

    const { result } = renderHook(() =>
      useScreenShake({
        events,
        tokens: VISIBLE_U1,
        prefersReducedMotion: false,
        random: () => 1,
      }),
    );

    expect(result.current.transform).toBe('none');
    expect(result.current.liveMessage).toBe('');
  });

  it('halves reduced-motion shakes and skips tiny manual shakes', () => {
    const { result } = renderHook(() =>
      useScreenShake({
        prefersReducedMotion: true,
        random: () => 1,
      }),
    );

    act(() => {
      result.current.shake(3, SCREEN_SHAKE_DURATION_MS);
    });

    expect(result.current.transform).toBe('none');
    expect(result.current.liveMessage).toBe('');

    act(() => {
      result.current.shake(8, SCREEN_SHAKE_DURATION_MS);
    });

    expect(result.current.transform).toBe('translate3d(4px, 4px, 0)');
    expect(result.current.liveMessage).toBe('heavy hit');
  });
});
