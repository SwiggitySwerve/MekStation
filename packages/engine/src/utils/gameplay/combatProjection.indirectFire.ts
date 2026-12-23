import type {
  IGameState,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IndirectFireBasis,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ILOSInterveningTerrainEffect } from '@/utils/gameplay/lineOfSight';
import type { IWeaponEquipmentFlags } from '@/utils/gameplay/specialWeaponMechanics';

import type { ICombatLineOfSightContext } from './combatProjection.los';

import {
  isIndirectFireCapable,
  semiGuidedTagIndirectFireBlockedReason,
} from './indirectFire';
import { resolveRepresentedIndirectFire } from './indirectFireResolution';
import { extractTargetIndirectBeaconStatus } from './indirectFireSpotters';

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
  pilotSpasByUnitId,
  rosterUnits,
  semiGuidedEquipment,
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
  readonly pilotSpasByUnitId?: Readonly<Record<string, readonly string[]>>;
  readonly rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
  readonly semiGuidedEquipment?: IWeaponEquipmentFlags;
}): IIndirectFireProjection | undefined {
  if (!directLosBlocked || !combatState) return undefined;

  const indirectWeapon = indirectWeapons.find((weapon) =>
    isIndirectFireCapable(weapon.id, weapon.name),
  );
  if (!indirectWeapon) return undefined;

  const { result, spotterLosResult } = resolveRepresentedIndirectFire({
    attackerId: attacker.unitId,
    attackingUnitIds,
    weaponId: indirectWeapon.id,
    weaponName: indirectWeapon.name,
    targetHex,
    gameState: combatState,
    grid,
    targetEntityId: targetUnitId,
    pilotSpasByUnitId,
    optionalRules,
    rosterUnits,
    losContext,
    directLosBlocked: true,
    semiGuidedEquipment,
  });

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

export function deriveIndirectFireUnavailableReason({
  combatState,
  targetUnitId,
  indirectWeapons,
  attackerUnitId,
  semiGuidedEquipment,
}: {
  readonly combatState?: IGameState | null;
  readonly targetUnitId?: string;
  readonly indirectWeapons: readonly Pick<IWeaponStatus, 'id' | 'name'>[];
  readonly attackerUnitId?: string;
  readonly semiGuidedEquipment?: IWeaponEquipmentFlags;
}): string | undefined {
  if (!combatState) return undefined;
  const indirectWeapon = indirectWeapons.find((weapon) =>
    isIndirectFireCapable(weapon.id, weapon.name),
  );
  if (!indirectWeapon) return undefined;

  const attackerUnit = attackerUnitId
    ? combatState.units[attackerUnitId]
    : undefined;
  const targetStatus = extractTargetIndirectBeaconStatus(
    combatState,
    targetUnitId,
    attackerUnit,
  );
  return semiGuidedTagIndirectFireBlockedReason({
    weaponId: indirectWeapon.id,
    weaponName: indirectWeapon.name,
    equipment: semiGuidedEquipment ?? { isSemiGuided: false },
    targetStatus: {
      tagDesignated: targetStatus.tagDesignated,
      ecmProtected: targetStatus.ecmProtected,
    },
  });
}
