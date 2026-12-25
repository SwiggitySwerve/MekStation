import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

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
  readonly isValidTarget: boolean | undefined;
}): IUnitToken {
  return isAnimating
    ? ({
        ...token,
        isValidTarget,
        facing,
      } as IUnitToken)
    : ({
        ...token,
        isValidTarget,
        position: displayPosition,
      } as IUnitToken);
}
