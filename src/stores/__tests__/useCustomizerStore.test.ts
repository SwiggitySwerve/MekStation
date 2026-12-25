/**
 * Tests for useCustomizerStore
 */

import { act, renderHook } from '@testing-library/react';

import { useCustomizerStore } from '@/stores/useCustomizerStore';

describe('useCustomizerStore', () => {
  // Reset store between tests
  beforeEach(() => {
    const { result } = renderHook(() => useCustomizerStore());
    act(() => {
      result.current.resetSettings();
    });
  });

  describe('Initial State', () => {
    it('should have default auto-mode settings', () => {
      const { result } = renderHook(() => useCustomizerStore());
      expect(result.current.autoModeSettings).toEqual({
        autoFillUnhittables: false,
        autoCompact: false,
        autoSort: false,
      });
    });
  });

  describe('Auto-Mode Settings', () => {
    it('should toggle autoFillUnhittables', () => {
      const { result } = renderHook(() => useCustomizerStore());

      expect(result.current.autoModeSettings.autoFillUnhittables).toBe(false);

      act(() => {
        result.current.toggleAutoFillUnhittables();
      });

      expect(result.current.autoModeSettings.autoFillUnhittables).toBe(true);

      act(() => {
        result.current.toggleAutoFillUnhittables();
      });

      expect(result.current.autoModeSettings.autoFillUnhittables).toBe(false);
    });

    it('should toggle autoCompact', () => {
      const { result } = renderHook(() => useCustomizerStore());

      expect(result.current.autoModeSettings.autoCompact).toBe(false);

      act(() => {
        result.current.toggleAutoCompact();
      });

      expect(result.current.autoModeSettings.autoCompact).toBe(true);
    });

    it('should disable autoSort when autoCompact is disabled', () => {
      const { result } = renderHook(() => useCustomizerStore());

      // First enable both
      act(() => {
        result.current.toggleAutoSort(); // This enables compact + sort
      });

      expect(result.current.autoModeSettings.autoSort).toBe(true);
      expect(result.current.autoModeSettings.autoCompact).toBe(true);

      // Now disable compact
      act(() => {
        result.current.toggleAutoCompact();
      });

      // Sort should be disabled when compact is disabled
      expect(result.current.autoModeSettings.autoCompact).toBe(false);
      expect(result.current.autoModeSettings.autoSort).toBe(false);
    });

    it('should enable autoCompact when autoSort is enabled', () => {
      const { result } = renderHook(() => useCustomizerStore());

      expect(result.current.autoModeSettings.autoCompact).toBe(false);
      expect(result.current.autoModeSettings.autoSort).toBe(false);

      act(() => {
        result.current.toggleAutoSort();
      });

      // Sort implies compact
      expect(result.current.autoModeSettings.autoSort).toBe(true);
      expect(result.current.autoModeSettings.autoCompact).toBe(true);
    });
  });

  describe('Reset Settings', () => {
    it('should reset all settings to defaults', () => {
      const { result } = renderHook(() => useCustomizerStore());

      // Change all settings
      act(() => {
        result.current.toggleAutoFillUnhittables();
        result.current.toggleAutoCompact();
      });

      // Verify changes
      expect(result.current.autoModeSettings.autoFillUnhittables).toBe(true);

      // Reset
      act(() => {
        result.current.resetSettings();
      });

      // Verify defaults
      expect(result.current.autoModeSettings).toEqual({
        autoFillUnhittables: false,
        autoCompact: false,
        autoSort: false,
      });
    });
  });
});
