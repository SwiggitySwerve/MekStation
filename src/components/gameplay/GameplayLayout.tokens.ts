import type {
  Facing,
  GameSide,
  IGameSession,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { GameplayVisibilityState } from '@/utils/gameplay/viewerVisibility';

import { buildGameplayTokens } from '@/lib/battle-session/gameplayTokens';
import { GamePhase, TokenUnitType } from '@/types/gameplay';
import { deriveValidWeaponTargetIds } from '@/utils/gameplay/combatTargetIds';
import { viewerKnownCombatState } from '@/utils/gameplay/viewerTokenVisibility';
import { resolveVisibilityStateWithOptionalRules } from '@/utils/gameplay/visibility';

interface BuildGameplayTokenProjectionParams {
  readonly currentState: IGameSession['currentState'];
  readonly config: IGameSession['config'];
  readonly session: IGameSession;
  readonly unitInfoLookup: Record<
    string,
    { readonly name: string; readonly side: GameSide }
  >;
  readonly selectedUnitId: string | null;
  readonly validTargetIds: readonly string[];
  readonly activeTargetId: string | null;
  readonly validPhysicalTargetIds: readonly string[];
  readonly activePhysicalTargetId: string | null;
  /** Composer secondary targets (attack-phase-intent-composer, D6). */
  readonly secondaryTargetIds?: readonly string[];
  /** Composer at-source infeasibility reasons by enemy unit id. */
  readonly attackInfeasibleReasonByUnitId?: Readonly<Record<string, string>>;
  readonly playerSide: GameSide;
  readonly localFogPlayerId: string;
  readonly visibilityState: GameplayVisibilityState;
  readonly combatGrid: IHexGrid | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly hasInteractiveSession: boolean;
  /** Unit whose activation it is (phase queue projection). */
  readonly activeUnitId?: string | null;
  /** The unit whose attack the viewer composes, and the torso (or turret) turn chosen. */
  readonly composingUnitId?: string | null;
  readonly composedTwist?: Facing | null;
  /** Display-only tonnage for session units that omit it (map miniatures). */
  readonly tonnageFallbackByUnitId?: Readonly<Record<string, number>>;
}

export function buildGameplayTokenProjection({
  currentState,
  config,
  session,
  unitInfoLookup,
  selectedUnitId,
  validTargetIds,
  activeTargetId,
  validPhysicalTargetIds,
  activePhysicalTargetId,
  secondaryTargetIds,
  attackInfeasibleReasonByUnitId,
  playerSide,
  localFogPlayerId,
  visibilityState,
  combatGrid,
  unitWeapons,
  selectedWeaponIds,
  hasInteractiveSession,
  activeUnitId,
  composingUnitId,
  composedTwist,
  tonnageFallbackByUnitId,
}: BuildGameplayTokenProjectionParams): readonly IUnitToken[] {
  const effectiveVisibilityState = resolveVisibilityStateWithOptionalRules(
    visibilityState,
    config.optionalRules,
  ).visibilityState as GameplayVisibilityState;

  const baseTokens = buildGameplayTokens({
    currentState,
    config,
    session,
    unitInfoLookup,
    selectedUnitId,
    validTargetIds:
      currentState.phase === GamePhase.WeaponAttack ? [] : validTargetIds,
    activeTargetId,
    validPhysicalTargetIds,
    activePhysicalTargetId,
    playerSide,
    localFogPlayerId,
    visibilityState: effectiveVisibilityState,
  });

  const weaponTargetIds = deriveValidWeaponTargetIds({
    // View-only: LOS blockers come from the units the viewer can see, the
    // same units as the map's weapon-range projection.
    currentState: viewerKnownCombatState(currentState, baseTokens),
    selectedUnitId,
    tokens: baseTokens,
    mapRadius: config.mapRadius,
    grid: combatGrid,
    unitWeapons,
    selectedWeaponIds,
    optionalRules: config.optionalRules,
    environmentalConditions: config.environmentalConditions,
  });

  const tokens = buildGameplayTokens({
    currentState,
    config,
    session,
    unitInfoLookup,
    selectedUnitId,
    validTargetIds: selectEffectiveTargetIds({
      currentState,
      hasInteractiveSession,
      validTargetIds,
      weaponTargetIds,
    }),
    activeTargetId,
    validPhysicalTargetIds,
    activePhysicalTargetId,
    secondaryTargetIds,
    attackInfeasibleReasonByUnitId,
    playerSide,
    localFogPlayerId,
    visibilityState: effectiveVisibilityState,
    activeUnitId,
    tonnageFallbackByUnitId,
  });
  // A vehicle's choice is its turret, which the token does not show.
  return tokens.map((token) =>
    token.unitId === composingUnitId &&
    token.unitType !== TokenUnitType.Vehicle &&
    typeof composedTwist === 'number' &&
    composedTwist !== (token.secondaryFacing ?? token.facing)
      ? { ...token, plannedTorso: composedTwist }
      : token,
  );
}

function selectEffectiveTargetIds({
  currentState,
  hasInteractiveSession,
  validTargetIds,
  weaponTargetIds,
}: {
  readonly currentState: IGameSession['currentState'];
  readonly hasInteractiveSession: boolean;
  readonly validTargetIds: readonly string[];
  readonly weaponTargetIds: readonly string[];
}): readonly string[] {
  if (currentState.phase === GamePhase.WeaponAttack && hasInteractiveSession) {
    return weaponTargetIds;
  }
  return validTargetIds;
}
