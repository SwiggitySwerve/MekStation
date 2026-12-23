/**
 * Layout Constants
 *
 * Centralized constants for layout dimensions, breakpoints, and z-indexes.
 * Single source of truth for responsive design values.
 */

// =============================================================================
// Sidebar Dimensions
// =============================================================================

// =============================================================================
// Z-Index Layers
// =============================================================================

// =============================================================================
// Breakpoints (matches Tailwind defaults)
// =============================================================================

/**
 * Canonical responsive breakpoint values.
 *
 * Other breakpoint shapes, including `src/utils/responsive.ts` lowercase
 * Tailwind keys and `src/hooks/useDeviceType.ts` mobile/tablet keys, derive
 * from this export.
 */
export const BREAKPOINTS = {
  /** Small devices (phones) */
  SM: 640,
  /** Medium devices (tablets) */
  MD: 768,
  /** Large devices (laptops) */
  LG: 1024,
  /** Extra large devices (desktops) */
  XL: 1280,
  /** 2XL devices (large desktops) */
  XXL: 1536,
} as const;

// =============================================================================
// Touch & Mobile
// =============================================================================

export const TOUCH = {
  /** Minimum touch target size per accessibility guidelines */
  MIN_TARGET_SIZE: 44,
  /** Standard touch spacing */
  SPACING: 8,
} as const;

// =============================================================================
// Animation Durations (in ms)
// =============================================================================

// =============================================================================
// Header Heights
// =============================================================================

export const HEADER = {
  /** Mobile header height in pixels */
  MOBILE_HEIGHT: 48,
  /** Desktop header height in pixels (if applicable) */
  DESKTOP_HEIGHT: 56,
} as const;
