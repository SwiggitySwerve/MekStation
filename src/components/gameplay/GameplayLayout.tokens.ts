import type { MutableRefObject } from 'react';

import type {
  GameSide,
  IGameSession,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { deriveValidWeaponTargetIds } from '@/utils/gameplay/combatTargetIds';
import {
  buildSessionVisibilityState,
  buildVisibilityState,
  resolveVisibilityStateWithOptionalRules,
  type VisibilitySessionSource,
  type VisibilityState,
} from '@/utils/gameplay/visibility';

import {
  buildGameplayTokens,
  type IFogContactObservation,
} from './GameplayLayout.viewModel';

export interface GameplayFogContactMemory {
  readonly sessionId: string;
  readonly memory: Map<string, IFogContactObservation>;
}

export type GameplayVisibilityState = VisibilityState & {
  readonly sideOwners: IGameSession['sideOwners'] | null;
};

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
  readonly fogContactMemory: Map<string, IFogContactObservation>;
  readonly combatGrid: IHexGrid | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly hasInteractiveSession: boolean;
  /** Unit whose activation it is (phase queue projection). */
  readonly activeUnitId?: string | null;
}

function isVisibilitySessionSource(
  value: IGameSession['currentState'] | VisibilitySessionSource,
): value is VisibilitySessionSource {
  return 'currentState' in value && 'config' in value;
}

export function buildGameplayVisibilityState(
  session: VisibilitySessionSource,
  combatGrid: IHexGrid | null,
): GameplayVisibilityState;
export function buildGameplayVisibilityState(
  currentState: IGameSession['currentState'],
  sideOwners: IGameSession['sideOwners'] | null | undefined,
  combatGrid: IHexGrid | null,
  optionalRules?: readonly string[],
): GameplayVisibilityState;
export function buildGameplayVisibilityState(
  sessionOrState: IGameSession['currentState'] | VisibilitySessionSource,
  sideOwnersOrGrid: IGameSession['sideOwners'] | IHexGrid | null | undefined,
  combatGrid?: IHexGrid | null,
  optionalRules?: readonly string[],
): GameplayVisibilityState {
  if (isVisibilitySessionSource(sessionOrState)) {
    return buildSessionVisibilityState(
      sessionOrState,
      (sideOwnersOrGrid as IHexGrid | null | undefined) ?? null,
    ) as GameplayVisibilityState;
  }

  return buildVisibilityState(sessionOrState, {
    sideOwners:
      (sideOwnersOrGrid as IGameSession['sideOwners'] | null | undefined) ??
      null,
    ...(combatGrid ? { grid: combatGrid } : {}),
    ...(optionalRules !== undefined ? { optionalRules } : {}),
  }) as GameplayVisibilityState;
}

export function resolveLocalFogPlayerId(
  sideOwners: IGameSession['sideOwners'] | null | undefined,
  playerSide: GameSide,
): string {
  return sideOwners?.[playerSide] ?? playerSide.toString();
}

export function resolveFogContactMemory(
  ref: MutableRefObject<GameplayFogContactMemory | null>,
  sessionId: string,
): Map<string, IFogContactObservation> {
  if (ref.current?.sessionId !== sessionId) {
    ref.current = { sessionId, memory: new Map() };
  }
  return ref.current.memory;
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
  fogContactMemory,
  combatGrid,
  unitWeapons,
  selectedWeaponIds,
  hasInteractiveSession,
  activeUnitId,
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
    fogContactMemory,
  });

  const weaponTargetIds = deriveValidWeaponTargetIds({
    currentState,
    selectedUnitId,
    tokens: baseTokens,
    mapRadius: config.mapRadius,
    grid: combatGrid,
    unitWeapons,
    selectedWeaponIds,
    optionalRules: config.optionalRules,
    environmentalConditions: config.environmentalConditions,
  });

  return buildGameplayTokens({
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
    fogContactMemory,
    activeUnitId,
  });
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
