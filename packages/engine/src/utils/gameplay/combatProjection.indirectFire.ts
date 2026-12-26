import type {
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IndirectFireBasis,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ILOSInterveningTerrainEffect } from '@/utils/gameplay/lineOfSight';

import type { ICombatLineOfSightContext } from './combatProjection.los';

import { isIndirectFireCapable, isMortar } from './indirectFire';
import { resolveRepresentedIndirectFire } from './indirectFireResolution';

export interface IIndirectFireProjection {
  readonly available: true;
  readonly spotterId: string | null;
  readonly basis: IndirectFireBasis;
  readonly toHitPenalty: number;
  readonly spotterAttackedThisTurn?: boolean;
  readonly forwardObserverApplied?: boolean;
  readonly commImplantApplied?: boolean;
  readonly penaltyCancelled?: number;
  readonly reason: string;
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
}

function formatIndirectFireReason({
  basis,
  spotterId,
  toHitPenalty,
  spotterAttackedThisTurn,
  forwardObserverApplied,
  commImplantApplied,
}: {
  readonly basis: IndirectFireBasis;
  readonly spotterId?: string | null;
  readonly toHitPenalty: number;
  readonly spotterAttackedThisTurn?: boolean;
  readonly forwardObserverApplied?: boolean;
  readonly commImplantApplied?: boolean;
}): string {
  if (basis === 'los') {
    const details = [
      spotterAttackedThisTurn === true
        ? 'spotter attacked this turn adds +1'
        : undefined,
      forwardObserverApplied
        ? 'Forward Observer cancels walked spotter penalty'
        : undefined,
      commImplantApplied
        ? 'Comm Implant reduces indirect spotter penalty by 1'
        : undefined,
    ].filter((detail): detail is string => detail !== undefined);
    const reason = `Indirect fire via spotter ${spotterId ?? 'unknown'} (+${toHitPenalty})`;
    return details.length > 0 ? `${reason}; ${details.join('; ')}` : reason;
  }
  if (basis === 'semi-guided-tag') {
    return 'Semi-guided indirect fire via TAG (no indirect penalty)';
  }
  if (basis === 'blind')
    return `Indirect fire without a spotter (+${toHitPenalty})`;
  return `Indirect fire via ${basis.toUpperCase()} beacon (+${toHitPenalty})`;
}

export function deriveIndirectFireProjection({
  attacker,
  attackingUnitIds,
  combatState,
  targetHex,
  targetUnitId,
  indirectWeapons,
  directLosBlocked,
  grid,
  optionalRules,
  losContext,
}: {
  readonly attacker: IUnitToken;
  readonly attackingUnitIds?: ReadonlySet<string>;
  readonly combatState?: IGameState | null;
  readonly targetHex: IHexCoordinate;
  readonly targetUnitId?: string;
  readonly indirectWeapons: readonly Pick<IWeaponStatus, 'id' | 'name'>[];
  readonly directLosBlocked: boolean;
  readonly grid: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly losContext?: ICombatLineOfSightContext;
}): IIndirectFireProjection | undefined {
  if (!directLosBlocked || !combatState) return undefined;

  const capable = indirectWeapons.filter((weapon) =>
    isIndirectFireCapable(weapon.id, weapon.name),
  );
  // The volley shares one line. A mortar's own is no use to a launcher, so it
  // counts only when the launchers have none.
  const lineOf = (weapon: Pick<IWeaponStatus, 'id' | 'name'>) =>
    resolveRepresentedIndirectFire({
      attackerId: attacker.unitId,
      attackingUnitIds,
      weaponId: weapon.id,
      weaponName: weapon.name,
      targetHex,
      gameState: combatState,
      grid,
      targetEntityId: targetUnitId,
      optionalRules,
      losContext,
      directLosBlocked: true,
    });
  const launcher = capable.find(({ id, name }) => !isMortar(id, name));
  const mortar = capable.find(({ id, name }) => isMortar(id, name));
  const launched = launcher && lineOf(launcher);
  const line =
    launched?.result.permitted || !mortar ? launched : lineOf(mortar);
  if (!line) return undefined;
  const { result, spotterLosResult } = line;

  if (!result.permitted || !result.isIndirect || !result.basis) {
    return undefined;
  }

  const spotterId = result.spotter?.entityId ?? null;
  return {
    available: true,
    spotterId,
    basis: result.basis,
    toHitPenalty: result.toHitPenalty,
    spotterAttackedThisTurn: result.spotterAttackedThisTurn,
    forwardObserverApplied: result.forwardObserverApplied,
    commImplantApplied: result.commImplantApplied,
    penaltyCancelled: result.spotterMovementPenaltyCancelled,
    interveningTerrainEffects:
      spotterLosResult?.interveningTerrainEffects ?? [],
    reason: formatIndirectFireReason({
      basis: result.basis,
      spotterId,
      toHitPenalty: result.toHitPenalty,
      spotterAttackedThisTurn: result.spotterAttackedThisTurn,
      forwardObserverApplied: result.forwardObserverApplied,
      commImplantApplied: result.commImplantApplied,
    }),
  };
}
