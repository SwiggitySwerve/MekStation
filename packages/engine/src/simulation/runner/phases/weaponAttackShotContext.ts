import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
} from '@/types/gameplay';
import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';
import type { ILOSDamageableCoverProvider } from '@/utils/gameplay/lineOfSight';

import { aimedLocationOf } from '@/utils/gameplay/aimedShots';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { isLiveWeaponJammed } from '@/utils/gameplay/attackLegality';
import { buildSecondaryTargetState } from '@/utils/gameplay/attackTargets';
import { callableShots, struckArc } from '@/utils/gameplay/calledShots';
import { resolveTargetDamageableCoverProvider } from '@/utils/gameplay/damageableCover';
import {
  narcHelpsToHit,
  iNarcHaywireModifier,
  iNarcHomingModifier,
  narcPodModifier,
} from '@/utils/gameplay/designatorMarkers';
import {
  getECMProtectedFlag,
  electronicWarfareFromUnits,
} from '@/utils/gameplay/electronicWarfare';
import { type calculateFiringArc } from '@/utils/gameplay/firingArc';
import { narcPodTeams } from '@/utils/gameplay/missileGuidance';
import { rangeBracketForLimits } from '@/utils/gameplay/range';
import { recordedFiringFacts } from '@/utils/gameplay/recordedFiringFacts';
import { terrainFeaturesAt } from '@/utils/gameplay/sessionTerrain';
import {
  getTargetCoverInfo,
  targetCoverOptionsForUnitState,
} from '@/utils/gameplay/terrainCover';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit';
import { impossibleRangeModifier } from '@/utils/gameplay/toHit/rangeModifiers';
import { reachesOnlyLegs } from '@/utils/gameplay/underwaterAttacks';
import {
  requestedWeaponFireMode,
  resolveWeaponFireMode,
} from '@/utils/gameplay/weaponAttackBuilder';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';
import { entryAt } from '@/utils/indexed';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IWeapon } from '../../ai/types';

import { DEFAULT_GUNNERY } from '../SimulationRunnerConstants';
import { hydrateC3StateForAttack } from './weaponAttackC3';
import {
  appendWeaponAttackInvalidEvent,
  weaponAttackRangeInvalidReason,
} from './weaponAttackContext';
import { iNarcHomingTeams } from './weaponAttackDesignatorMarkers';
import { isClusterSlugMode } from './weaponAttackFiringModeClassifiers';
import {
  type getSelectedFiringMode,
  isSemiGuidedAmmoSelectedForWeapon,
} from './weaponAttackFiringModes';
import { validateLineOfSightForAttack } from './weaponAttackLineOfSight';
import { buildWeaponAttackModifierPayload } from './weaponAttackModifierPayload';
import { calculateWeaponAttackToHit } from './weaponAttackToHit';

export function buildWeaponAttackShotContext(options: {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly unitId: string;
  readonly weaponId: string;
  readonly firedTargetIds?: readonly string[];
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly attackEvent: IAttackEvent;
  readonly attackerNow: IGameState['units'][string];
  readonly targetNow: IGameState['units'][string];
  readonly targetId: string;
  readonly baseWeapon: IWeapon;
  readonly selectedMode: ReturnType<typeof getSelectedFiringMode>;
  readonly ammoWeaponType: string;
}):
  | {
      readonly distance: number;
      readonly rangeBracket: ReturnType<typeof rangeBracketForLimits>;
      readonly indirectFireResolution: ReturnType<
        typeof validateLineOfSightForAttack
      >['indirectFireResolution'];
      readonly indirectFirePenalty: number;
      readonly declaredAttack: ReturnType<
        typeof buildWeaponAttackModifierPayload
      >;
      readonly firingArc: ReturnType<typeof calculateFiringArc>;
      readonly targetPartialCover: boolean;
      readonly onlyLegs: boolean;
      readonly aimedLocation: AimedLocation | undefined;
      readonly calledShotDirection: CalledShot | undefined;
      readonly damageableCoverProvider: ILOSDamageableCoverProvider | undefined;
    }
  | undefined {
  const asked = options.attackEvent.payload.calledShots?.[options.weaponId];
  const calledShot = !!asked;
  const teammateCalledShot =
    options.attackEvent.payload.teammateCalledShots?.[options.weaponId] ===
    true;
  const distance = weaponAttackDistance(options.attackerNow, options.targetNow);
  const rangeBracket = rangeBracketForLimits(
    distance,
    options.baseWeapon.shortRange,
    options.baseWeapon.mediumRange,
    options.baseWeapon.longRange,
    options.baseWeapon.extremeRange,
  );
  const rangeInvalidReason = weaponAttackRangeInvalidReason(
    distance,
    rangeBracket,
    options.attackerNow,
    options.baseWeapon,
  );
  if (rangeInvalidReason) {
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId: options.targetId,
      weaponId: options.weaponId,
      reason: rangeInvalidReason,
    });
    return undefined;
  }

  const aimedLocation = aimedLocationOf(
    options.attackerNow,
    options.targetNow,
    { ...options.baseWeapon, mode: options.selectedMode?.id },
    options.attackEvent.payload.aimedLocations?.[options.targetId],
  );
  const hydratedAttacker = buildWeaponAttackAttackerToHitState(
    options.attackerNow,
    options.attackerNow.gunnery ?? DEFAULT_GUNNERY,
    {
      ...options.baseWeapon,
      aimedLocation,
      ...(options.selectedMode?.id === 'Pulse' && { mode: 'Pulse' as const }),
    },
    options.targetId,
    buildSecondaryTargetState(
      options.currentState,
      options.unitId,
      options.targetId,
      options.firedTargetIds,
    ),
    {
      firingFacts:
        distance === 0 || options.attackerNow.combatState?.kind === 'vehicle'
          ? recordedFiringFacts(options.currentState, options.events)?.[
              options.unitId
            ]
          : undefined,
      terrainFeatures: terrainFeaturesAt(
        options.grid,
        options.attackerNow.position,
      ),
      calledShot,
      teammateCalledShot,
      applyLocalCalledShotAbilityReduction: false,
    },
  );
  const attackerState = {
    ...hydratedAttacker,
    ...(isClusterSlugMode(options.baseWeapon, options.selectedMode) && {
      firesClusterRound: true,
    }),
    ...(options.selectedMode?.id === 'Pulse' && { riscPulseShot: true }),
  };
  const fireMode = requestedWeaponFireMode(
    options.weaponId,
    options.attackEvent.payload,
  );
  const lineOfSight = validateLineOfSightForAttack({
    fireMode,
    location:
      options.baseWeapon.location ??
      options.attackerNow.weaponLocationById?.[options.weaponId],
    currentState: options.currentState,
    events: options.events,
    gameId: options.gameId,
    grid: options.grid,
    unitId: options.unitId,
    targetId: options.targetId,
    weaponId: options.weaponId,
    weaponName: options.baseWeapon.name,
    attackerPosition: options.attackerNow.position,
    targetPosition: options.targetNow.position,
    optionalRules: options.optionalRules,
  });
  if (!lineOfSight.permitted) {
    return undefined;
  }

  const targetCoverOptions = targetCoverOptionsForUnitState(options.targetNow);
  const targetCoverInfo = options.grid
    ? getTargetCoverInfo(
        options.grid,
        options.attackerNow.position,
        options.targetNow.position,
        targetCoverOptions,
        lineOfSight.directLosResult,
      )
    : null;
  const targetPartialCover = targetCoverInfo?.partialCover ?? false;
  const targetState = buildWeaponAttackTargetToHitState(
    options.targetNow,
    targetPartialCover,
    terrainFeaturesAt(options.grid, options.targetNow.position),
  );
  const indirectFireResolution = lineOfSight.indirectFireResolution;
  const isIndirectFire =
    indirectFireResolution?.permitted === true &&
    indirectFireResolution.isIndirect;
  const indirectFirePenalty =
    isIndirectFire && indirectFireResolution
      ? indirectFireResolution.toHitPenalty
      : 0;
  const targetEcmProtected = targetEcmProtectedForWeaponAttack({
    ...options,
    targetId: options.targetId,
  });
  const semiGuidedAmmoSelected = isSemiGuidedAmmoSelectedForWeapon(
    options.attackerNow,
    options.baseWeapon,
    options.selectedMode,
  );
  const c3State =
    isIndirectFire ||
    resolveWeaponFireMode(
      options.weaponId,
      fireMode,
      options.baseWeapon.name,
    ) === 'Indirect'
      ? undefined
      : hydrateC3StateForAttack(options.currentState, options.manifestsByUnit);
  const semiGuidedTagContext = {
    isSemiGuided: semiGuidedAmmoSelected,
    targetTagDesignated: options.targetNow.tagDesignated,
    isIndirectFire,
    indirectFirePenalty,
    isBlindLob: isIndirectFire && indirectFireResolution?.basis === 'blind',
  };
  const toHitCalc = calculateWeaponAttackToHit({
    attackerState,
    targetState,
    rangeBracket,
    distance,
    attackerId: options.unitId,
    attackerUnit: options.attackerNow,
    targetUnit: options.targetNow,
    targetPosition: options.targetNow.position,
    weapon: options.baseWeapon,
    c3State,
    isIndirectFire,
    optionalRules: options.optionalRules,
    grid: options.grid,
    currentState: options.currentState,
    semiGuidedTagContext,
  });
  // An impossible range has no serializable modifier. Preserve finite TNs
  // (including ordinary difficult shots capped at 13).
  const blockedRange = impossibleRangeModifier(toHitCalc.modifiers);
  if (blockedRange) {
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId: options.targetId,
      weaponId: options.weaponId,
      reason: 'OutOfRange',
      details: blockedRange.description,
    });
    return undefined;
  }
  const homingMark = iNarcHomingModifier({
    attackerTeamId: options.attackerNow.side as string,
    homingTeams: iNarcHomingTeams(options.targetNow),
    targetEcmProtected,
    weapon: options.baseWeapon,
    ammoState: usableAmmo(options.attackerNow),
  });
  const narcMark = narcPodModifier({
    attackerTeamId: options.attackerNow.side,
    markedTeams: narcPodTeams(options.targetNow),
    targetEcmProtected,
    weapon: options.baseWeapon,
    ammoState: usableAmmo(options.attackerNow),
    isIndirect: isIndirectFire,
    ruleOn: narcHelpsToHit(options.optionalRules),
  });
  // The same limits as a player's order; a call that fails them moves nothing.
  const calledShotDirection = callableShots(
    options.optionalRules,
    options.targetNow,
    targetPartialCover,
  ).find((shot) => shot === asked && !aimedLocation);
  const firingArc = struckArc(
    options.attackerNow.position,
    options.targetNow,
    calledShotDirection,
  );
  const declaredAttack = buildWeaponAttackModifierPayload({
    toHitCalc,
    indirectFirePenalty,
    iNarcHomingModifier: homingMark,
    narcPodModifier: narcMark,
    iNarcHaywireModifier: iNarcHaywireModifier(options.attackerNow),
    grid: options.grid,
    lineOfSight,
    targetPosition: options.targetNow.position,
    environmentalConditions: options.environmentalConditions,
    weapon: options.baseWeapon,
    attacker: options.attackerNow,
    target: options.targetNow,
    semiGuidedTagContext,
    currentState: options.currentState,
    ...(isIndirectFire && {
      lineFrom: lineOfSight.indirectFireResolution?.spotterId ?? null,
    }),
    manifestsByUnit: options.manifestsByUnit,
  });

  if (
    isLiveWeaponJammed(
      entryAt(options.currentState.units, options.unitId),
      options.baseWeapon.id,
    )
  ) {
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId: options.targetId,
      weaponId: options.weaponId,
      reason: 'WeaponJammed',
    });
    return undefined;
  }

  return {
    distance,
    rangeBracket,
    indirectFireResolution,
    indirectFirePenalty,
    declaredAttack,
    firingArc,
    aimedLocation,
    calledShotDirection,
    targetPartialCover,
    onlyLegs:
      options.grid !== undefined &&
      reachesOnlyLegs(
        options.grid,
        options.baseWeapon,
        options.attackerNow,
        options.targetNow,
      ),
    damageableCoverProvider: targetPartialCover
      ? resolveTargetDamageableCoverProvider({
          grid: options.grid,
          attackerPosition: options.attackerNow.position,
          targetPosition: options.targetNow.position,
          coverOptions: targetCoverOptions,
          isIndirect: isIndirectFire,
          directLosResult: lineOfSight.directLosResult,
          losOptions: lineOfSight.directLosOptions,
        })
      : undefined,
  };
}

function targetEcmProtectedForWeaponAttack(options: {
  readonly currentState: IGameState;
  readonly unitId: string;
  readonly targetId: string;
  readonly attackerNow: IGameState['units'][string];
  readonly targetNow: IGameState['units'][string];
}): boolean {
  return getECMProtectedFlag(
    options.targetNow.position,
    options.targetNow.side,
    options.attackerNow.side,
    electronicWarfareFromUnits(options.currentState.units),
  );
}
