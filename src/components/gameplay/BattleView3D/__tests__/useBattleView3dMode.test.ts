import { act, renderHook } from '@testing-library/react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

import { useBattleView3dMode } from '../useBattleView3dMode';

beforeEach(() => {
  act(() => {
    useTacticalSettingsStore.getState().resetToDefaults();
  });
  localStorage.clear();
});

describe('useBattleView3dMode', () => {
  it('is off by default: the Tabletop board stays the play view', () => {
    const detect = jest.fn(() => true);
    const { result } = renderHook(() => useBattleView3dMode(detect));
    expect(result.current.enabled).toBe(false);
    expect(result.current.status).toBe('off');
    expect(result.current.active).toBe(false);
    expect(result.current.notice).toBeNull();
    // No WebGL probe until the player opts in.
    expect(detect).not.toHaveBeenCalled();
  });

  it('activates when toggled on and WebGL is available, and persists the choice', () => {
    const detect = jest.fn(() => true);
    const { result } = renderHook(() => useBattleView3dMode(detect));
    act(() => result.current.toggle());
    expect(result.current.enabled).toBe(true);
    expect(result.current.status).toBe('active');
    expect(result.current.active).toBe(true);
    expect(detect).toHaveBeenCalledTimes(1);
    const persisted = JSON.parse(
      localStorage.getItem('tactical-settings:v1') ?? '{}',
    ) as { state?: { battleView3d?: boolean } };
    expect(persisted.state?.battleView3d).toBe(true);
  });

  it('falls back to the playable map with an Orbit notice when WebGL is unavailable', () => {
    const { result } = renderHook(() => useBattleView3dMode(() => false));
    act(() => result.current.toggle());
    expect(result.current.enabled).toBe(true);
    expect(result.current.status).toBe('unsupported');
    expect(result.current.active).toBe(false);
    expect(result.current.notice).toBe(
      'Orbit is unavailable because this browser cannot start WebGL. Showing the playable map instead.',
    );
  });

  it('falls back after a lost context and retries when toggled off and on', () => {
    const { result } = renderHook(() => useBattleView3dMode(() => true));
    act(() => result.current.toggle());
    act(() => result.current.markContextLost());
    expect(result.current.status).toBe('context-lost');
    expect(result.current.active).toBe(false);
    expect(result.current.notice).toBe(
      'Orbit stopped because the WebGL context was lost. Showing the playable map instead.',
    );

    act(() => result.current.toggle());
    expect(result.current.status).toBe('off');
    expect(result.current.notice).toBeNull();
    act(() => result.current.toggle());
    expect(result.current.status).toBe('active');
  });

  it('restores a persisted preference', () => {
    act(() => {
      useTacticalSettingsStore.getState().setBattleView3d(true);
    });
    const { result } = renderHook(() => useBattleView3dMode(() => true));
    expect(result.current.enabled).toBe(true);
    expect(result.current.active).toBe(true);
  });
});
