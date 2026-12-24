/**
 * The orders that change how a unit moves before it moves: another mode for a
 * LandAirMech or QuadVee, and one level up or down for whatever flies low.
 */
import type {
  IRuntimeMovementStateChangedPayload,
  MovementConversionMode,
  MovementStateOrder,
} from '@/types/gameplay';

import type { MovementStateContext } from './movementStateContext';

import {
  altitudeChange,
  climbUnavailableReason,
  descendUnavailableReason,
} from './runtimeAltitudeRules';
import {
  normalizedCommandConversionMode,
  runtimeConversionActionUnavailableReason,
  runtimeConversionCommandMetadata,
  runtimeLamAirMekAutomaticLandingPatch,
} from './runtimeConversionRules';
import { runtimeStateUnavailableReason } from './runtimeMovementStateAvailability';

type StateChange = Omit<IRuntimeMovementStateChangedPayload, 'unitId'>;

interface IStateOrderRule {
  readonly refusal: (ctx: MovementStateContext) => string | null;
  readonly change: (ctx: MovementStateContext) => StateChange;
}

/** Mode names as the player reads them. */
export const CONVERSION_MODE_LABELS = {
  mek: 'Mek Mode',
  airmek: 'AirMek Mode',
  fighter: 'Fighter Mode',
  vehicle: 'Vehicle Mode',
} as const satisfies Partial<Record<MovementConversionMode, string>>;

function conversion(
  mode: keyof typeof CONVERSION_MODE_LABELS,
): IStateOrderRule {
  return {
    refusal(ctx) {
      const unavailable = runtimeStateUnavailableReason(ctx);
      if (unavailable) return unavailable;
      const profile = ctx.movementCapability?.unitHeightProfile;
      if (profile?.kind !== 'lam' && profile?.kind !== 'quadvee')
        return 'Unit has no conversion movement profile.';
      if (
        normalizedCommandConversionMode(
          ctx.activeUnitConversionMode,
          profile,
        ) === normalizedCommandConversionMode(mode, profile)
      )
        return `Unit is already in ${CONVERSION_MODE_LABELS[mode]}.`;
      return runtimeConversionActionUnavailableReason(ctx, mode);
    },
    change: (ctx) => ({
      source: 'conversion_action',
      conversionMode: mode,
      ...runtimeConversionCommandMetadata(ctx, mode),
      ...runtimeLamAirMekAutomaticLandingPatch(ctx, mode),
      unitHeight: null,
    }),
  };
}

const RULES: Readonly<Record<MovementStateOrder, IStateOrderRule>> = {
  climb: {
    refusal: climbUnavailableReason,
    change: (ctx) => altitudeChange(ctx, 1),
  },
  descend: {
    refusal: descendUnavailableReason,
    change: (ctx) => altitudeChange(ctx, -1),
  },
  'mek-mode': conversion('mek'),
  'airmek-mode': conversion('airmek'),
  'fighter-mode': conversion('fighter'),
  'vehicle-mode': conversion('vehicle'),
};

/** Why the unit may not be given the order now, or null. */
export function movementStateRefusal(
  ctx: MovementStateContext,
  order: MovementStateOrder,
): string | null {
  return RULES[order].refusal(ctx);
}

/** What the order records. */
export function movementStateChange(
  ctx: MovementStateContext,
  order: MovementStateOrder,
): StateChange {
  return RULES[order].change(ctx);
}
