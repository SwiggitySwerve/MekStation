import { act, renderHook } from '@testing-library/react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

beforeEach(() => {
  // Reset store and localStorage between tests so state never leaks.
  act(() => {
    useTacticalSettingsStore.getState().resetToDefaults();
  });
  localStorage.clear();
});

// =============================================================================
// Setters
// =============================================================================

describe('useTacticalSettingsStore — setters', () => {
  it('setCenterOnActiveUnit updates centerOnActiveUnit', () => {
    const { result } = renderHook(() => useTacticalSettingsStore());
    act(() => result.current.setCenterOnActiveUnit(true));
    expect(result.current.centerOnActiveUnit).toBe(true);
  });

  it('setHighContrast updates highContrast', () => {
    const { result } = renderHook(() => useTacticalSettingsStore());
    act(() => result.current.setHighContrast(true));
    expect(result.current.highContrast).toBe(true);
  });
});

// =============================================================================
// setReducedMotion
// =============================================================================

describe('useTacticalSettingsStore — reducedMotion', () => {
  it('turns reducedMotion on and off', () => {
    const { result } = renderHook(() => useTacticalSettingsStore());
    act(() => result.current.setReducedMotion(true));
    expect(result.current.reducedMotion).toBe(true);
    act(() => result.current.setReducedMotion(false));
    expect(result.current.reducedMotion).toBe(false);
  });
});

// =============================================================================
// resetToDefaults
// =============================================================================

describe('useTacticalSettingsStore — resetToDefaults', () => {
  it('resets all settings to defaults', () => {
    const { result } = renderHook(() => useTacticalSettingsStore());
    act(() => {
      result.current.setCenterOnActiveUnit(true);
    });
    act(() => result.current.resetToDefaults());
    expect(result.current.centerOnActiveUnit).toBe(false);
  });
});

// =============================================================================
// battleView3d persistence (opt-in 3D battle view)
// =============================================================================

describe('useTacticalSettingsStore — battleView3d persistence', () => {
  const KEY = 'tactical-settings:v1';
  const writePayload = (state: Record<string, unknown>): void => {
    localStorage.setItem(KEY, JSON.stringify({ state, version: 0 }));
  };
  const rehydrate = async (): Promise<void> => {
    await act(async () => {
      await useTacticalSettingsStore.persist.rehydrate();
    });
  };

  it('loads a payload written before the field existed with 3D off', async () => {
    // Settings the store no longer has do not stop the rest from loading.
    writePayload({ minimapSize: 'large', centerOnActiveUnit: true });
    await rehydrate();
    const state = useTacticalSettingsStore.getState();
    expect(state.battleView3d).toBe(false);
    expect(state.centerOnActiveUnit).toBe(true);
    expect(state).not.toHaveProperty('minimapSize');
  });

  it('round-trips battleView3d true through localStorage', async () => {
    act(() => useTacticalSettingsStore.getState().setBattleView3d(true));
    const raw = localStorage.getItem(KEY);
    expect(JSON.parse(raw!).state.battleView3d).toBe(true);

    act(() => useTacticalSettingsStore.getState().resetToDefaults());
    expect(useTacticalSettingsStore.getState().battleView3d).toBe(false);
    localStorage.setItem(KEY, raw!);
    await rehydrate();
    expect(useTacticalSettingsStore.getState().battleView3d).toBe(true);
  });

  it('does not throw on a bad value and keeps 3D off', async () => {
    writePayload({ battleView3d: 'yes', centerOnActiveUnit: true });
    await expect(rehydrate()).resolves.toBeUndefined();
    const state = useTacticalSettingsStore.getState();
    expect(state.battleView3d).toBe(false);
    // The Zod persist merge discards the whole payload on any invalid field
    // (zodPersistMerge), so the other settings fall back to defaults too.
    expect(state.centerOnActiveUnit).toBe(false);
  });
});
