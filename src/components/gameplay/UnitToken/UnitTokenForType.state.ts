import type {
  IHexCoordinate,
  IUnitToken,
  MapIsometricRotationStep,
} from '@/types/gameplay';

export function tokenFogOpacity(token: IUnitToken): number {
  if (token.fogStatus === 'lastKnown') return 0.62;
  return 1;
}

export function tokenCombatProjectionData(
  combatProjectionValidTarget: boolean | undefined,
): string | undefined {
  if (combatProjectionValidTarget === undefined) return undefined;
  return combatProjectionValidTarget ? 'true' : 'false';
}

export function isometricVisibilityLabel(
  isOcclusionHighlighted: boolean,
  isometricOcclusionReason: string | undefined,
  isometricVisibilityRuleReason: string | undefined,
): string {
  return [
    isOcclusionHighlighted
      ? (isometricOcclusionReason ?? 'Isometric visibility highlighted')
      : null,
    isometricVisibilityRuleReason,
  ]
    .filter((part): part is string => Boolean(part))
    .join('; ');
}

/**
 * The token as its body is drawn on a flat board that lies turned. The body
 * stands upright there, so each heading it shows takes the turn of the board.
 */
export function turnedToken(
  token: IUnitToken,
  step: MapIsometricRotationStep,
): IUnitToken {
  if (step === 0) return token;
  const turned: Record<string, unknown> = { ...token };
  for (const key of SHOWN_FACINGS)
    if (typeof turned[key] === 'number')
      turned[key] = ((turned[key] as number) + step) % 6;
  return turned as unknown as IUnitToken;
}
/** Every field of a token that points somewhere on the board. */
const SHOWN_FACINGS = [
  'facing',
  'secondaryFacing',
  'plannedTorso',
  'turretFacing',
  'frontTurretFacing',
] as const;

export function renderTimeToken({
  token,
  displayPosition,
  isAnimating,
  facing,
  isValidTarget,
}: {
  readonly token: IUnitToken;
  readonly displayPosition: IHexCoordinate;
  readonly isAnimating: boolean;
  readonly facing: IUnitToken['facing'];
  readonly isValidTarget: boolean;
}): IUnitToken {
  return isAnimating
    ? { ...token, isValidTarget, facing }
    : { ...token, isValidTarget, position: displayPosition };
}
