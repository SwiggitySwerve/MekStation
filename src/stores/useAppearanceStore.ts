/**
 * Appearance Store
 *
 * Manages visual appearance settings: accent color, font size, animation level,
 * and UI theme. Supports live preview with draft state.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { DEFAULT_UI_THEME } from '@/constants/appearance';
import {
  AppearancePersistedSchema,
  type AppearancePersisted,
} from '@/stores/utils/persistedStoreSchemas';
import { createZodPersistMerge } from '@/stores/utils/zodPersistMerge';

/**
 * Global UI theme variants
 */
export type UITheme = AppearancePersisted['uiTheme'];

/**
 * Accent color options
 */
export type AccentColor =
  | 'amber'
  | 'cyan'
  | 'emerald'
  | 'rose'
  | 'violet'
  | 'blue';

/**
 * Font size options
 */
export type FontSize = 'small' | 'medium' | 'large';

/**
 * Animation preference
 */
export type AnimationLevel = 'full' | 'reduced' | 'none';

/**
 * Appearance settings that support live preview with save/revert
 */
export interface AppearanceSettings {
  accentColor: AccentColor;
  fontSize: FontSize;
  animationLevel: AnimationLevel;
  uiTheme: UITheme;
}

/** Appearance store state without its actions. */
interface AppearanceData extends AppearanceSettings {
  // Draft appearance for live preview (not persisted)
  draftAppearance: AppearanceSettings | null;
  hasUnsavedUITheme: boolean;
  hasUnsavedOtherAppearance: boolean;
}

/**
 * Appearance store state
 */
export interface AppearanceState extends AppearanceData {
  // Actions for persisted settings (immediate save)
  setAccentColor: (color: AccentColor) => void;
  setUITheme: (theme: UITheme) => void;

  // Draft actions for live preview (requires explicit save)
  setDraftAccentColor: (color: AccentColor) => void;
  setDraftFontSize: (size: FontSize) => void;
  setDraftAnimationLevel: (level: AnimationLevel) => void;
  setDraftUITheme: (theme: UITheme) => void;
  saveUITheme: () => void;
  saveOtherAppearance: () => void;
  revertAppearance: () => void;
  initDraftAppearance: () => void;

  // Reset
  resetToDefaults: () => void;
}

const DEFAULT_APPEARANCE: AppearanceData = {
  accentColor: 'amber',
  fontSize: 'medium',
  animationLevel: 'full',
  uiTheme: DEFAULT_UI_THEME,
  draftAppearance: null,
  hasUnsavedUITheme: false,
  hasUnsavedOtherAppearance: false,
};

/** The four saved settings, without drafts and flags. */
const savedAppearance = (state: AppearanceSettings): AppearanceSettings => ({
  accentColor: state.accentColor,
  fontSize: state.fontSize,
  animationLevel: state.animationLevel,
  uiTheme: state.uiTheme,
});

/** The draft with `change` on it, started from the saved settings. */
const editDraft = (
  state: AppearanceState,
  change: Partial<AppearanceSettings>,
) => ({
  draftAppearance: {
    ...(state.draftAppearance ?? savedAppearance(state)),
    ...change,
  },
});

/**
 * Appearance store with localStorage persistence
 */
export const useAppearanceStore = create<AppearanceState>()(
  persist(
    (set) => ({
      ...DEFAULT_APPEARANCE,

      // Direct setters (immediately persisted)
      setAccentColor: (color) =>
        set((state) => ({
          accentColor: color,
          draftAppearance: state.draftAppearance
            ? { ...state.draftAppearance, accentColor: color }
            : null,
        })),
      setUITheme: (theme) =>
        set((state) => ({
          uiTheme: theme,
          draftAppearance: state.draftAppearance
            ? { ...state.draftAppearance, uiTheme: theme }
            : null,
          hasUnsavedUITheme: false,
        })),

      // Draft setters for live preview (not persisted until save)
      setDraftAccentColor: (color) =>
        set((state) => ({
          ...editDraft(state, { accentColor: color }),
          hasUnsavedOtherAppearance: true,
        })),

      setDraftFontSize: (size) =>
        set((state) => ({
          ...editDraft(state, { fontSize: size }),
          hasUnsavedOtherAppearance: true,
        })),

      setDraftAnimationLevel: (level) =>
        set((state) => ({
          ...editDraft(state, { animationLevel: level }),
          hasUnsavedOtherAppearance: true,
        })),

      // Draft UITheme - tracked separately from other appearance settings
      setDraftUITheme: (theme) =>
        set((state) => ({
          ...editDraft(state, { uiTheme: theme }),
          hasUnsavedUITheme: true,
        })),

      // Initialize draft with current saved values (call when entering settings)
      initDraftAppearance: () =>
        set((state) => ({
          draftAppearance: savedAppearance(state),
          hasUnsavedUITheme: false,
          hasUnsavedOtherAppearance: false,
        })),

      // Save UI Theme only (separate from other appearance settings)
      saveUITheme: () =>
        set((state) => {
          if (!state.draftAppearance) return state;
          return {
            uiTheme: state.draftAppearance.uiTheme,
            hasUnsavedUITheme: false,
          };
        }),

      // Save other appearance settings (accent, font, animation) - NOT theme
      saveOtherAppearance: () =>
        set((state) => {
          if (!state.draftAppearance) return state;
          return {
            accentColor: state.draftAppearance.accentColor,
            fontSize: state.draftAppearance.fontSize,
            animationLevel: state.draftAppearance.animationLevel,
            hasUnsavedOtherAppearance: false,
          };
        }),

      // Revert draft to saved state (call when leaving settings without save)
      revertAppearance: () =>
        set({
          draftAppearance: null,
          hasUnsavedUITheme: false,
          hasUnsavedOtherAppearance: false,
        }),

      resetToDefaults: () =>
        set({
          ...DEFAULT_APPEARANCE,
        }),
    }),
    {
      name: 'mekstation-appearance',
      storage: createJSONStorage(() => window.localStorage),
      // Validate the rehydrated `localStorage` payload against a Zod schema;
      // a corrupt payload is discarded and the store keeps its default state.
      merge: (persisted, current) => {
        const merged = createZodPersistMerge<AppearanceState>(
          AppearancePersistedSchema,
          'mekstation-appearance',
        )(persisted, current);
        return {
          ...merged,
          draftAppearance: current.draftAppearance
            ? {
                ...current.draftAppearance,
                uiTheme: merged.uiTheme,
                accentColor: merged.accentColor,
              }
            : null,
        };
      },
      // Don't persist draft state
      partialize: (state) => savedAppearance(state),
    },
  ),
);
