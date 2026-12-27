/**
 * Zod schemas for persisted (`localStorage`) store payloads; unknown or broken
 * saved settings fall back to defaults. New backward-compatible fields use
 * `.optional()`, never `.default()`, which makes a field required in the
 * inferred input type and rejects older payloads.
 */

import { z } from 'zod';

import { LEGACY_UI_THEMES, UI_THEMES } from '@/constants/appearance';

// =============================================================================
// mekstation-accessibility  (useAccessibilityStore)
// =============================================================================

/** Persisted shape of `useAccessibilityStore` — see `AccessibilityState`. */
export const AccessibilityPersistedSchema = z.object({
  highContrast: z.boolean(),
  reduceMotion: z.boolean(),
});

// =============================================================================
// mekstation-appearance  (useAppearanceStore — partialized)
// =============================================================================

/** Persisted shape of `useAppearanceStore` — the `partialize` subset. */
export const AppearancePersistedSchema = z.object({
  accentColor: z.enum(['amber', 'cyan', 'emerald', 'rose', 'violet', 'blue']),
  fontSize: z.enum(['small', 'medium', 'large']),
  animationLevel: z.enum(['full', 'reduced', 'none']),
  // A retired theme id restores as its replacement rather than discarding
  // the whole appearance payload.
  uiTheme: z.preprocess(
    (theme) =>
      typeof theme === 'string' ? (LEGACY_UI_THEMES[theme] ?? theme) : theme,
    z.enum(UI_THEMES),
  ),
});
export type AppearancePersisted = z.infer<typeof AppearancePersistedSchema>;

// =============================================================================
// mekstation-ui-behavior  (useUIBehaviorStore)
// =============================================================================

/** Persisted shape of `useUIBehaviorStore` — see `UIBehaviorState`. */
export const UIBehaviorPersistedSchema = z.object({
  confirmOnClose: z.boolean(),
  showTooltips: z.boolean(),
});

// =============================================================================
// tactical-settings:v1  (useTacticalSettingsStore)
// =============================================================================

/**
 * Persisted shape of `useTacticalSettingsStore`.
 *
 * All fields are optional so payloads written before a new field was added are
 * accepted and merged with defaults rather than discarded entirely.
 */
export const TacticalSettingsPersistedSchema = z.object({
  centerOnActiveUnit: z.boolean().optional(),
  automaticSteps: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
  highContrast: z.boolean().optional(),
  battleView3d: z.boolean().optional(),
});

// =============================================================================
// mekstation-customizer-settings  (useCustomizerSettingsStore — partialized)
// =============================================================================

/** Persisted shape of `useCustomizerSettingsStore` — the `partialize` subset. */
export const CustomizerSettingsPersistedSchema = z.object({
  armorDiagramMode: z.enum(['schematic', 'silhouette']),
  armorDiagramVariant: z.enum([
    'clean-tech',
    'neon-operator',
    'tactical-hud',
    'premium-material',
    'megamek',
  ]),
});
