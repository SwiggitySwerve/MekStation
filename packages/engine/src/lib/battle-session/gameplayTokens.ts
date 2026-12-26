import type { IGameSession, IUnitToken } from '@/types/gameplay';

import {
  unitStateToToken,
  type IFogProjection,
  type IUnitStateToTokenFlags,
} from '@/lib/battle-session/unitStateToToken';
import { GamePhase, GameSide } from '@/types/gameplay';
import {
  deriveTokenVisibility,
  type ITokenVisibility,
  type IViewerVisibility,
} from '@/utils/gameplay/viewerVisibility';

const DEFAULT_FOG_SENSOR_RANGE = 10;

export function buildEventActorLookup(
  units: IGameSession['units'],
): Record<string, string> {
  const lookup: Record<string, string> = {};
  for (const unit of units) {
    // `unitRef` is a catalog/library id (e.g. `shadow-hawk-shd-2h`,
    // `custom-<uuid>`); the display name is what players recognize.
    lookup[unit.id] = unit.name || unit.unitRef;
  }
  return lookup;
}

export interface IBuildGameplayTokensParams extends IViewerVisibility {
  readonly currentState: IGameSession['currentState'];
  readonly session: IGameSession;
  readonly selectedUnitId: string | null;
  readonly validTargetIds: readonly string[];
  readonly activeTargetId: string | null;
  readonly validPhysicalTargetIds?: readonly string[];
  readonly activePhysicalTargetId?: string | null;
  /**
   * Composed-volley secondary targets:
   * enemies carrying at least one weapon assignment beyond the primary.
   * The primary rides `activeTargetId` (the caller rebinds it to the
   * composer's primary while the composer is active).
   */
  readonly secondaryTargetIds?: readonly string[];
  /**
   * At-source feasibility while composing (twist-aware): unit id → the
   * rules-backed reason NO weapon of the composing unit can engage it.
   */
  readonly attackInfeasibleReasonByUnitId?: Readonly<Record<string, string>>;
  /** Unit whose activation it is (phase queue projection); marked on the board. */
  readonly activeUnitId?: string | null;
  /**
   * Display-only tonnage by session unit id for units whose session record
   * omits it. Sizes map miniatures only; the session's own tonnage wins.
   */
  readonly tonnageFallbackByUnitId?: Readonly<Record<string, number>>;
}

const UNKNOWN_UNIT_INFO = { name: 'Unknown', side: GameSide.Player } as const;

/** Null means the viewer knows no place for the unit: withhold the token. */
function buildFogProjection(
  params: IBuildGameplayTokensParams,
  unitId: string,
  visibility: ITokenVisibility,
): IFogProjection | null {
  if (params.config.fogOfWar !== true) return {};
  // Under fog every token is marked; the map withholds an unmarked one.
  if (visibility.isOwnedSide) {
    return { fogStatus: 'visible', sensorRange: DEFAULT_FOG_SENSOR_RANGE };
  }
  if (visibility.isVisibleEnemy) return { fogStatus: 'visible' };
  // Only the view says where an unseen unit was last seen.
  const known = params.currentState.fogView?.contacts[unitId]?.lastKnown;
  if (!known) return null;
  return {
    fogStatus: 'lastKnown',
    lastKnownPosition: known.position,
    // Overrides the live facing on the token, so every board shows the
    // facing as last observed.
    facing: known.facing,
  };
}

function isActiveTokenTarget(
  params: IBuildGameplayTokensParams,
  unitId: string,
  canBeTargetedByViewer: boolean,
): boolean {
  if (!canBeTargetedByViewer) return false;
  if (params.currentState.phase === GamePhase.WeaponAttack) {
    return params.activeTargetId !== null && unitId === params.activeTargetId;
  }
  if (params.currentState.phase === GamePhase.PhysicalAttack) {
    return (
      params.activePhysicalTargetId !== null &&
      unitId === params.activePhysicalTargetId
    );
  }
  return false;
}

function buildTokenFlags(
  params: IBuildGameplayTokensParams,
  unitId: string,
  unitInfo: { readonly name: string; readonly side: GameSide },
  visibility: ITokenVisibility,
): IUnitStateToTokenFlags {
  const isValidTarget =
    visibility.canBeTargetedByViewer &&
    (params.validTargetIds.includes(unitId) ||
      params.validPhysicalTargetIds?.includes(unitId));
  const isSecondaryTarget =
    visibility.canBeTargetedByViewer &&
    params.currentState.phase === GamePhase.WeaponAttack &&
    (params.secondaryTargetIds?.includes(unitId) ?? false);
  const attackInfeasibleReason =
    visibility.canBeTargetedByViewer && unitInfo.side !== params.playerSide
      ? params.attackInfeasibleReasonByUnitId?.[unitId]
      : undefined;

  return {
    isSelected: unitId === params.selectedUnitId,
    isValidTarget,
    isActiveTarget: isActiveTokenTarget(
      params,
      unitId,
      visibility.canBeTargetedByViewer,
    ),
    isSecondaryTarget,
    attackInfeasibleReason,
    isActiveUnit:
      !visibility.isHidden &&
      params.activeUnitId != null &&
      unitId === params.activeUnitId,
  };
}

export function buildGameplayTokens(
  params: IBuildGameplayTokensParams,
): IUnitToken[] {
  const sessionUnits = new Map(
    params.session.units.map((unit) => [unit.id, unit]),
  );
  return Object.entries(params.currentState.units).flatMap(
    ([unitId, state]) => {
      // A unit that withdrew is off the map, and its hex is free.
      if (state.hasRetreated) return [];
      const unitInfo = params.unitInfoLookup[unitId] || UNKNOWN_UNIT_INFO;
      const visibility = deriveTokenVisibility(
        params,
        unitId,
        params.unitInfoLookup[unitId],
        state,
      );
      const fog = buildFogProjection(params, unitId, visibility);
      if (!fog) return [];

      const sessionUnit = sessionUnits.get(unitId);
      return [
        unitStateToToken(
          unitId,
          state,
          {
            ...unitInfo,
            playedBy: sessionUnit?.playedBy,
            unitType: sessionUnit?.unitType,
            tonnage: sessionUnit
              ? (sessionUnit.tonnage ??
                params.tonnageFallbackByUnitId?.[unitId])
              : undefined,
          },
          buildTokenFlags(params, unitId, unitInfo, visibility),
          fog,
          visibility.isHidden,
        ),
      ];
    },
  );
}
