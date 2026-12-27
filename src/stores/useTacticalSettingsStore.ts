/**
 * Tactical HUD settings, saved to localStorage under `tactical-settings:v1`.
 * `reducedMotion` starts from `prefers-reduced-motion: reduce` and
 * `highContrast` from `prefers-contrast: more`.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { TacticalSettingsPersistedSchema } from '@/stores/utils/persistedStoreSchemas';
import { createZodPersistMerge } from '@/stores/utils/zodPersistMerge';

export interface TacticalSettingsState {
  /**
   * Move the battle map to each unit the viewer knows as its turn comes.
   * Defaults to false: the map frames the whole battle.
   */
  centerOnActiveUnit: boolean;
  /**
   * Take battle steps with nothing to choose without a press, until the next
   * choice, new injury or revealed enemy. Defaults to true.
   */
  automaticSteps: boolean;
  /**
   * Disable all movement-heavy animations and use immediate state changes or
   * low-motion fades instead. Auto-initialised from `prefers-reduced-motion`.
   */
  reducedMotion: boolean;
  /**
   * Enable high-contrast tactical overlays and command states.
   * Auto-initialised from `prefers-contrast: more`.
   */
  highContrast: boolean;
  /**
   * Render the battle map with the opt-in WebGL 3D view instead of the SVG
   * board. Defaults to false; the 2.5D board stays the default (D-3d).
   */
  battleView3d: boolean;

  setCenterOnActiveUnit: (enabled: boolean) => void;
  setAutomaticSteps: (enabled: boolean) => void;
  setReducedMotion: (enabled: boolean) => void;
  setHighContrast: (enabled: boolean) => void;
  setBattleView3d: (enabled: boolean) => void;

  /** Reset all settings to their computed defaults. */
  resetToDefaults: () => void;
}

/** Keys that are action functions, not state — used to type the defaults object. */
type ActionKeys =
  | 'setCenterOnActiveUnit'
  | 'setAutomaticSteps'
  | 'setReducedMotion'
  | 'setHighContrast'
  | 'setBattleView3d'
  | 'resetToDefaults';

/**
 * Read `prefers-reduced-motion: reduce` at store creation time.
 * Returns false during SSR where `window` is unavailable.
 */
function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Read `prefers-contrast: more` at store creation time.
 * Returns false during SSR where `window` is unavailable.
 */
function readPrefersHighContrast(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-contrast: more)').matches;
}

/**
 * Compute the default state. Called once on module load so media-query defaults
 * are baked into the initial state before the persist middleware rehydrates.
 */
function buildDefaults(): Omit<TacticalSettingsState, ActionKeys> {
  const reducedMotion = readPrefersReducedMotion();
  const highContrast = readPrefersHighContrast();
  return {
    centerOnActiveUnit: false,
    automaticSteps: true,
    reducedMotion,
    highContrast,
    battleView3d: false,
  };
}

const DEFAULT_TACTICAL_SETTINGS = buildDefaults();

const STORE_KEY = 'tactical-settings:v1';

export const useTacticalSettingsStore = create<TacticalSettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_TACTICAL_SETTINGS,

      setCenterOnActiveUnit: (enabled) => set({ centerOnActiveUnit: enabled }),
      setAutomaticSteps: (enabled) => set({ automaticSteps: enabled }),
      setReducedMotion: (enabled) => set({ reducedMotion: enabled }),
      setHighContrast: (enabled) => set({ highContrast: enabled }),
      setBattleView3d: (enabled) => set({ battleView3d: enabled }),

      resetToDefaults: () => set({ ...DEFAULT_TACTICAL_SETTINGS }),
    }),
    {
      name: STORE_KEY,
      storage: createJSONStorage(() => window.localStorage),
      // Validate the rehydrated localStorage payload against the Zod schema.
      // A corrupt or outdated payload is discarded; the store keeps defaults.
      merge: createZodPersistMerge<TacticalSettingsState>(
        TacticalSettingsPersistedSchema,
        STORE_KEY,
      ),
    },
  ),
);
