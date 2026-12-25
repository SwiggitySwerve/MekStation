/**
 * Customizer Store
 *
 * Manages the active customizer state including:
 * - UI preferences and settings
 */

import { create } from 'zustand';

/**
 * Auto-mode settings for critical slot management
 */
export interface AutoModeSettings {
  /** Automatically fill empty slots when structure/armor changes */
  readonly autoFillUnhittables: boolean;
  /** Automatically compact equipment after placement */
  readonly autoCompact: boolean;
  /** Automatically sort equipment by size after placement */
  readonly autoSort: boolean;
}

/**
 * Customizer store state
 */
export interface CustomizerState {
  // Auto-mode settings
  autoModeSettings: AutoModeSettings;

  // Actions
  toggleAutoFillUnhittables: () => void;
  toggleAutoCompact: () => void;
  toggleAutoSort: () => void;
  resetSettings: () => void;
}

/**
 * Default auto-mode settings
 */
const DEFAULT_AUTO_SETTINGS: AutoModeSettings = {
  autoFillUnhittables: false,
  autoCompact: false,
  autoSort: false,
};

/**
 * Customizer store for managing active editing state
 */
export const useCustomizerStore = create<CustomizerState>((set) => ({
  // Initial state
  autoModeSettings: DEFAULT_AUTO_SETTINGS,

  // Actions
  toggleAutoFillUnhittables: () =>
    set((state) => ({
      autoModeSettings: {
        ...state.autoModeSettings,
        autoFillUnhittables: !state.autoModeSettings.autoFillUnhittables,
      },
    })),

  toggleAutoCompact: () =>
    set((state) => ({
      autoModeSettings: {
        ...state.autoModeSettings,
        autoCompact: !state.autoModeSettings.autoCompact,
        // Auto sort implies auto compact, so disable sort if compact is being disabled
        autoSort: !state.autoModeSettings.autoCompact
          ? state.autoModeSettings.autoSort
          : false,
      },
    })),

  toggleAutoSort: () =>
    set((state) => ({
      autoModeSettings: {
        ...state.autoModeSettings,
        // Sort includes compact, so enable compact if sort is being enabled
        autoCompact: !state.autoModeSettings.autoSort
          ? true
          : state.autoModeSettings.autoCompact,
        autoSort: !state.autoModeSettings.autoSort,
      },
    })),

  resetSettings: () =>
    set({
      autoModeSettings: DEFAULT_AUTO_SETTINGS,
    }),
}));
