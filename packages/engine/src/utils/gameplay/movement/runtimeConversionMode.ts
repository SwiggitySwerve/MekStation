import type {
  IMovementCapability,
  IUnitGameState,
  MovementConversionMode,
  MovementHeatProfile,
  MovementMotiveMode,
  MovementUnitHeightProfile,
} from '@/types/gameplay';

import {
  isLamUnitType,
  isQuadVeeUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

import {
  hasPendingConversionMovementCost,
  pendingConversionMovementCost,
} from './conversionAccounting';

const NUMERIC_LAM_CONVERSION_MODES = {
  1: 'airmek',
  2: 'fighter',
} as const;

const NUMERIC_QUADVEE_CONVERSION_MODES = {
  1: 'vehicle',
} as const;

const STRING_CONVERSION_MODES: Readonly<
  Record<string, 'mek' | 'airmek' | 'fighter' | 'vehicle'>
> = {
  mek: 'mek',
  mech: 'mek',
  airmek: 'airmek',
  airmech: 'airmek',
  fighter: 'fighter',
  vehicle: 'vehicle',
  tracked: 'vehicle',
  wheeled: 'vehicle',
};

export type RuntimeConversionMode = 'mek' | 'airmek' | 'fighter' | 'vehicle';

export interface IQuadVeeRuntimeModeInput {
  readonly conversionMode?: MovementConversionMode | number;
  readonly unitType?: string;
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
}

export function normalizedConversionMode(
  value: MovementConversionMode | number | undefined,
  profile: Pick<MovementUnitHeightProfile, 'kind'> | undefined,
): RuntimeConversionMode | undefined {
  if (typeof value === 'number') {
    if (value === 0) return 'mek';
    if (profile?.kind === 'lam') {
      return NUMERIC_LAM_CONVERSION_MODES[
        value as keyof typeof NUMERIC_LAM_CONVERSION_MODES
      ];
    }
    if (profile?.kind === 'quadvee') {
      return NUMERIC_QUADVEE_CONVERSION_MODES[
        value as keyof typeof NUMERIC_QUADVEE_CONVERSION_MODES
      ];
    }
    return undefined;
  }

  return value === undefined ? undefined : STRING_CONVERSION_MODES[value];
}

/** Whether a QuadVee or LAM is out of its 'Mech mode. */
export function movesInOtherMode(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile | undefined,
): boolean {
  if (profile?.kind !== 'quadvee' && profile?.kind !== 'lam') return false;
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  return mode === 'vehicle' || mode === 'airmek' || mode === 'fighter';
}

/**
 * True only when explicit typed runtime conversion facts identify a QuadVee in
 * vehicle mode (`QuadVee.CONV_MODE_VEHICLE`, pinned MegaMek `48fcb2f64`
 * `QuadVee.java:63,314-343,401-405`).
 *
 * Numeric `1` is shared with `LandAirMek.CONV_MODE_AIR_MEK`, so it resolves to
 * QuadVee vehicle mode only when QuadVee identity is explicitly disambiguated
 * via `unitHeightProfile`, `unitType`, or tracked/wheeled `movementMode`.
 */
export function isExplicitQuadVeeVehicleMode(
  input: IQuadVeeRuntimeModeInput,
): boolean {
  const { conversionMode, movementMode, unitHeightProfile, unitType } = input;
  if (conversionMode === undefined) return false;
  if (unitHeightProfile && unitHeightProfile.kind !== 'quadvee') {
    return false;
  }
  const canonicalType = normalizedKey(unitType);
  if (isLamUnitType(canonicalType)) {
    return false;
  }
  if (
    conversionMode === 'vehicle' ||
    conversionMode === 'tracked' ||
    conversionMode === 'wheeled'
  ) {
    return true;
  }
  if (conversionMode !== 1) return false;
  return (
    unitHeightProfile?.kind === 'quadvee' ||
    isQuadVeeUnitType(canonicalType) ||
    movementMode === 'tracked' ||
    movementMode === 'wheeled'
  );
}

/**
 * Single pure owner for active conversion-in-progress (`Entity.convertingNow`
 * during the Movement phase), backed by `conversionAccounting.ts`.
 */
export function isRuntimeConversionInProgress(
  unit:
    | Pick<
        IUnitGameState,
        'pendingConversionStepCount' | 'pendingConversionMpCost'
      >
    | undefined,
): boolean {
  if (!unit) return false;
  return hasPendingConversionMovementCost(pendingConversionMovementCost(unit));
}

/** The jump MP a converted unit is left with; undefined leaves it as it was. */
export function conversionModeJumpMP(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile,
): number | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (profile.kind === 'lam' && mode === 'fighter') return 0;
  // MegaMek 48fcb2f64 `QuadVee.getJumpMP` (QuadVee.java:266-273): no jumping
  // in vehicle mode or while `convertingNow`.
  return profile.kind === 'quadvee' &&
    (mode === 'vehicle' || isRuntimeConversionInProgress(unit))
    ? 0
    : undefined;
}

/**
 * Single pure owner for QuadVee runtime movement heat profile
 * (pinned MegaMek `48fcb2f64` `QuadVee.java:311-343`):
 * - Vehicle mode and not converting (`!convertingNow`): `'none'` (0 heat).
 * - Vehicle mode while actively converting (`convertingNow`): `'mek'`.
 * - Settled Mek mode when overriding a vehicle base capability: `'mek'`.
 */
export function quadVeeRuntimeMovementHeatProfile(
  unit: Pick<
    IUnitGameState,
    | 'conversionMode'
    | 'unitType'
    | 'pendingConversionStepCount'
    | 'pendingConversionMpCost'
  >,
  capability: Pick<IMovementCapability, 'movementHeatProfile' | 'movementMode'>,
  profile: MovementUnitHeightProfile,
): MovementHeatProfile | undefined {
  if (profile.kind !== 'quadvee') return undefined;
  if (
    isExplicitQuadVeeVehicleMode({
      conversionMode: unit.conversionMode,
      unitType: unit.unitType,
      unitHeightProfile: profile,
    })
  ) {
    return isRuntimeConversionInProgress(unit) ? 'mek' : 'none';
  }
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (
    mode === 'mek' &&
    (capability.movementHeatProfile === 'none' ||
      capability.movementMode === 'tracked' ||
      capability.movementMode === 'wheeled')
  ) {
    return 'mek';
  }
  return undefined;
}

export interface IQuadVeeFallBlockOptions {
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
  readonly inMovementPhase?: boolean;
  readonly convertingNow?: boolean;
}

/**
 * True when an explicit vehicle-mode QuadVee is exempt from falling PSRs
 * (pinned MegaMek `48fcb2f64` `QuadVee.java:401-405`): vehicle mode cannot fall
 * except while actively converting during the Movement phase.
 */
export function isQuadVeeVehicleFallBlocked(
  unit:
    | Pick<
        IUnitGameState,
        | 'conversionMode'
        | 'unitType'
        | 'pendingConversionStepCount'
        | 'pendingConversionMpCost'
      >
    | undefined,
  options?: IQuadVeeFallBlockOptions,
): boolean {
  if (
    !unit ||
    !isExplicitQuadVeeVehicleMode({
      conversionMode: unit.conversionMode,
      unitType: unit.unitType,
      movementMode: options?.movementMode,
      unitHeightProfile: options?.unitHeightProfile,
    })
  ) {
    return false;
  }
  const inMovementPhase = options?.inMovementPhase ?? true;
  const convertingNow =
    options?.convertingNow ?? isRuntimeConversionInProgress(unit);
  return !(inMovementPhase && convertingNow);
}
