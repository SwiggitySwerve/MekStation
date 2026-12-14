/** @spec openspec/specs/to-hit-resolution/spec.md */
import type { ICombatRangeHex } from '@/types/gameplay';
import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type {
  IAttackDeclaredPayload,
  IToHitModifier,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';
import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType, RangeBracket } from '@/types/gameplay';
import { attackingUnitIdsForState } from '@/utils/gameplay/attackResolutionLifecycle';
import { primaryTargetThisTurn } from '@/utils/gameplay/attackTargets';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { applyEnvironmentalConditionsToAttackDeclaredPayload } from '@/utils/gameplay/combatProjection.conditions';
import { resolveSessionCombatLineOfSightContext } from '@/utils/gameplay/combatProjection.los';
import {
  combatStateForProjection,
  combatStateWithRosterUnitTypes,
} from '@/utils/gameplay/combatProjection.state';
import { deriveFoldedState } from '@/utils/gameplay/gameState';
import { mapEventSuffix } from '@/utils/gameplay/gameState/foldRevision';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateOccupiedLOS } from '@/utils/gameplay/lineOfSight.occupied';
import { recordedFiringFacts } from '@/utils/gameplay/recordedFiringFacts';
import { modifiersEqual } from '@/utils/gameplay/toHit/aggregation';

import type { IApplyAttackInput } from './InteractiveSession.actions.attackTypes';

import {
  prepareAttackContext,
  type IAttackPreResolution,
} from './attackContext';
import {
  projectionTokensForSession,
  weaponStatusForAttack,
} from './InteractiveSession.actions.attackProjectionInputs';

export function indirectInterveningTerrainEffects(input: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly targetHex: IHexCoordinate;
  readonly targetId?: string;
  readonly indirectFireResolution?: IIndirectFireResolution;
}): ReturnType<typeof calculateOccupiedLOS>['interveningTerrainEffects'] {
  const { session, grid, targetHex, indirectFireResolution } = input;
  if (
    indirectFireResolution?.permitted !== true ||
    indirectFireResolution.isIndirect !== true ||
    !indirectFireResolution.spotterId
  ) {
    return [];
  }

  const spotter = session.currentState.units[indirectFireResolution.spotterId];
  if (!spotter) return [];
  const losContext = resolveSessionCombatLineOfSightContext(session, grid);
  return calculateOccupiedLOS(
    losContext,
    spotter.position,
    targetHex,
    spotter.id,
    input.targetId,
    session.currentState.units,
  ).interveningTerrainEffects;
}

type UnitStateWithPilotSpas = IGameSession['currentState']['units'][string] & {
  readonly abilities?: readonly string[];
  readonly pilotSpas?: readonly string[];
};

function pilotSpasByUnitIdFromState(
  session: IGameSession,
): Readonly<Record<string, readonly string[]>> {
  const pilotSpasByUnitId: Record<string, readonly string[]> = {};
  for (const [unitId, unit] of Object.entries(session.currentState.units)) {
    const state = unit as UnitStateWithPilotSpas;
    const spas = state.pilotSpas ?? state.abilities;
    if (spas) pilotSpasByUnitId[unitId] = spas;
  }
  return pilotSpasByUnitId;
}

export function deriveCommittedAttackProjection({
  input,
  weaponAttacks,
  targetHex,
}: {
  readonly input: IApplyAttackInput;
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly targetHex: IHexCoordinate;
}): ICombatRangeHex | undefined {
  if (!input.grid?.hexes.has(coordToKey(targetHex))) return undefined;

  const tokens = projectionTokensForSession(
    input.session,
    input.attackerId,
    input.targetId,
  );
  const attacker = tokens.find((token) => token.unitId === input.attackerId);
  if (!attacker) return undefined;

  const combatState = combatStateWithRosterUnitTypes(
    combatStateForProjection(input.session.currentState),
    input.session.units,
  );

  return deriveCombatRangeHexes({
    attacker,
    targetUnitId: input.targetId,
    primaryTargetId: primaryTargetThisTurn(input.session, input.attackerId),
    attackingUnitIds: attackingUnitIdsForState(
      input.session.currentState,
      input.session.events,
    ),
    firingFactsByUnit: recordedFiringFacts(
      input.session.currentState,
      input.session.events,
      input.session.units,
    ),
    hexes: [targetHex],
    grid: input.grid,
    tokens,
    weapons: weaponAttacks.map((weapon) =>
      weaponStatusForAttack(
        weapon,
        combatState.units[input.attackerId],
        input.weaponModesByWeaponId?.[weapon.weaponId],
      ),
    ),
    combatState,
    optionalRules: input.session.config.optionalRules,
    environmentalConditions: input.session.config.environmentalConditions,
  })[0];
}

function preResolutionFromProjection(
  projection: ICombatRangeHex | undefined,
): IAttackPreResolution | undefined {
  if (
    projection?.indirectFireAvailable !== true ||
    projection.indirectFireBasis === undefined
  ) {
    return undefined;
  }

  return {
    kind: 'indirect',
    resolution: {
      permitted: true,
      isIndirect: true,
      spotterId: projection.indirectFireSpotterId ?? null,
      basis: projection.indirectFireBasis,
      toHitPenalty: projection.indirectFireToHitPenalty ?? 0,
      forwardObserverApplied: projection.indirectFireForwardObserver,
      // Audit C-5: the spotter-attacked flag replaces the retired
      // spotterGunnery/spotterSkillModifier fields (artillery-only rule).
      spotterAttackedThisTurn: projection.indirectFireSpotterAttacked,
      spotterMovementPenaltyCancelled: projection.indirectFirePenaltyCancelled,
    },
  };
}

function enrichedWeaponAttackData(input: {
  readonly payload: IAttackDeclaredPayload;
  readonly projection: ICombatRangeHex;
  readonly weaponAttacks: readonly IWeaponAttack[];
}): IAttackDeclaredPayload['weaponAttacks'] {
  const { payload, projection, weaponAttacks } = input;
  const projectionByWeaponId = new Map(
    projection.weaponRangeOptions.map((option) => [option.weaponId, option]),
  );
  const attacksByWeaponId = new Map(
    weaponAttacks.map((weapon) => [weapon.weaponId, weapon]),
  );

  return (payload.weaponAttacks ?? []).map((attack) => {
    const projected = projectionByWeaponId.get(attack.weaponId);
    const source = attacksByWeaponId.get(attack.weaponId);
    return {
      ...attack,
      ...(source?.mode ? { mode: source.mode } : {}),
      ...(projected?.rangeBracket
        ? { rangeBracket: projected.rangeBracket }
        : {}),
      ...(projected?.toHitNumber !== undefined
        ? { toHitNumber: projected.toHitNumber }
        : {}),
      ...(projected?.toHitModifiers
        ? { modifiers: projected.toHitModifiers }
        : {}),
    };
  });
}

/**
 * Complete-game AI compact-payload compatibility gate: returns true ONLY when
 * every field `enrichAttackDeclaredEventFromProjection` would add beyond the
 * committed `declareAttack` payload is provably redundant (Short range, Direct
 * mode, no C3, no indirect fire, identical volley TN/modifiers, and uniform
 * per-weapon Short/Direct/TN/modifiers). Any semantic detail retains full data.
 */
function canPreserveCompactAttackPayload(
  session: IGameSession,
  eventIndex: number,
  payload: IAttackDeclaredPayload,
  projection: ICombatRangeHex,
  weaponAttacks: readonly IWeaponAttack[],
  effectiveRange: IAttackDeclaredPayload['range'],
  effectiveToHitNumber: number,
  effectiveModifiers: readonly IToHitModifier[],
): boolean {
  if (
    effectiveRange !== RangeBracket.Short ||
    payload.range !== undefined ||
    projection.c3BenefitApplied === true ||
    projection.indirectFireAvailable === true ||
    Boolean(projection.indirectFireSpotterId) ||
    effectiveToHitNumber !== payload.toHitNumber ||
    !modifiersEqual(effectiveModifiers, payload.modifiers) ||
    !payload.weaponAttacks?.length ||
    session.events
      .slice(eventIndex + 1)
      .some((e) => e.type === GameEventType.IndirectFireSpotterSelected)
  ) {
    return false;
  }
  const byProjection = new Map(
    projection.weaponRangeOptions.map((option) => [option.weaponId, option]),
  );
  const bySource = new Map(weaponAttacks.map((w) => [w.weaponId, w]));
  return payload.weaponAttacks.every((attack) => {
    const projected = byProjection.get(attack.weaponId);
    const source = bySource.get(attack.weaponId);
    return (
      projected !== undefined &&
      attack.mode === undefined &&
      (source?.mode === undefined || source.mode === 'Direct') &&
      projected.rangeBracket === RangeBracket.Short &&
      attack.toHitNumber === undefined &&
      attack.modifiers === undefined &&
      projected.toHitNumber === effectiveToHitNumber &&
      projected.toHitModifiers !== undefined &&
      modifiersEqual(projected.toHitModifiers, effectiveModifiers)
    );
  });
}

/**
 * Stamps the committed-attack projection's to-hit data onto the AttackDeclared
 * payload that `resolveAttack` rolls against.
 *
 * Audit B-1 (W1.1) invariant: this stamp is only legal because the projection
 * hydrates attacker/target state through the SAME
 * buildWeaponAttackAttackerToHitState / buildWeaponAttackTargetToHitState
 * builders declareAttack uses (see combatProjection.toHit.ts), so the stamped
 * number contains the engine's full hydrated modifier set (pilot wounds,
 * sensor hits, actuator damage, SPAs, quirks, evasion, called shot) PLUS
 * projection-only context the engine cannot derive here (C3 bracket election,
 * ground-to-air altitude, vehicle turret pivot, per-weapon brackets). It must
 * never regress to a hand-built subset of the engine's state.
 *
 * Only events at or after `appendedFromIndex` (the event count before this
 * declaration) are candidates. A declaration the engine rejected appends no
 * AttackDeclared, and an earlier one for the same attacker and target is a
 * recorded event that must never change (AGENTS.md invariant 7, D-8).
 */
export function enrichAttackDeclaredEventFromProjection(input: {
  readonly session: IGameSession;
  readonly appendedFromIndex: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly projection: ICombatRangeHex | undefined;
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly compactRedundantFields?: boolean;
}): IGameSession {
  const {
    session,
    appendedFromIndex,
    attackerId,
    targetId,
    projection,
    weaponAttacks,
    compactRedundantFields = false,
  } = input;
  const eventIndex = session.events.findLastIndex((event, index) => {
    if (index < appendedFromIndex) return false;
    if (event.type !== GameEventType.AttackDeclared) return false;
    const payload = event.payload as IAttackDeclaredPayload;
    return payload.attackerId === attackerId && payload.targetId === targetId;
  });
  if (eventIndex === -1) return session;

  const event = session.events[eventIndex];
  const payload = event.payload as IAttackDeclaredPayload;
  let enrichedPayload: IAttackDeclaredPayload;
  if (projection === undefined) {
    const environmentalConditions = session.config.environmentalConditions;
    if (!environmentalConditions) return session;
    const updated = applyEnvironmentalConditionsToAttackDeclaredPayload({
      payload,
      weaponAttacks,
      environmentalConditions,
      attackerUnit: session.currentState.units[attackerId],
      targetUnit: session.currentState.units[targetId],
    });
    if (!updated) return session;
    enrichedPayload = updated;
  } else {
    if (!projection.attackable || projection.toHitNumber === undefined)
      return session;
    const range =
      projection.rangeBracket === RangeBracket.OutOfRange
        ? payload.range
        : projection.rangeBracket;
    const modifiers = projection.toHitModifiers ?? payload.modifiers;
    if (
      compactRedundantFields &&
      canPreserveCompactAttackPayload(
        session,
        eventIndex,
        payload,
        projection,
        weaponAttacks,
        range,
        projection.toHitNumber,
        modifiers,
      )
    ) {
      return session;
    }
    enrichedPayload = {
      ...payload,
      range,
      toHitNumber: projection.toHitNumber,
      modifiers,
      weaponAttacks: enrichedWeaponAttackData({
        payload,
        projection,
        weaponAttacks,
      }),
    };
  }
  const events = mapEventSuffix(
    session.events,
    eventIndex,
    (candidate, index) => {
      if (index === eventIndex) {
        return {
          ...candidate,
          payload: enrichedPayload,
        };
      }
      if (
        candidate.type === GameEventType.IndirectFireSpotterSelected &&
        projection?.indirectFireSpotterId
      ) {
        // Audit C-5: stamp the spotter-attacked flag (the retired
        // spotterGunnery/spotterSkillModifier stamps described an
        // artillery-only modifier that never applied to LRM indirect fire).
        return {
          ...candidate,
          payload: {
            ...candidate.payload,
            spotterAttackedThisTurn: projection.indirectFireSpotterAttacked,
          },
        };
      }
      return candidate;
    },
  );

  return {
    ...session,
    events,
    currentState: deriveFoldedState(
      session.id,
      events,
      session.currentState.rangedRules,
    ),
  };
}

export function attackPreResolutionForInteractiveAttack(params: {
  readonly input: IApplyAttackInput;
  readonly committedAttackProjection: ICombatRangeHex | undefined;
  readonly usableWeaponAttacks: readonly IWeaponAttack[];
}): IAttackPreResolution | undefined {
  const { input, committedAttackProjection, usableWeaponAttacks } = params;
  const projectedPreResolution = preResolutionFromProjection(
    committedAttackProjection,
  );
  if (projectedPreResolution) return projectedPreResolution;
  if (committedAttackProjection !== undefined) return undefined;
  if (!input.grid || usableWeaponAttacks.length === 0) return undefined;

  const pilotSpasByUnitId =
    input.pilotSpasByUnitId ?? pilotSpasByUnitIdFromState(input.session);
  const losContext = resolveSessionCombatLineOfSightContext(
    input.session,
    input.grid,
  );
  return prepareAttackContext({
    attackerId: input.attackerId,
    weaponIds: usableWeaponAttacks.map((weapon) => weapon.weaponId),
    targetId: input.targetId,
    gameState: combatStateWithRosterUnitTypes(
      input.session.currentState,
      input.session.units,
    ),
    attackingUnitIds: attackingUnitIdsForState(
      input.session.currentState,
      input.session.events,
    ),
    grid: losContext.grid,
    losContext,
    pilotSpasByUnitId,
    optionalRules: input.session.config.optionalRules,
  });
}
