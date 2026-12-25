import type { IAttackInvalidPayload } from '@/types/gameplay/GameSessionAttackEvents';
import type {
  IGameIntent,
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import { getHeatMovementPenalty } from '@/constants/heat';
import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  canLocalPeerControlUnit,
  GameEventType,
  GamePhase,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import { findDuplicateWeaponIds } from '@/utils/gameplay/attackLegality';
import { createAttackLockedEvent } from '@/utils/gameplay/gameEvents/combat';
import {
  COMMITTED_DECLARATION_REASON,
  isActivationComplete,
} from '@/utils/gameplay/gameSessionActivation';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement/standaloneStandUp';
import { movementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { isOccupancyDisclosingMovementRejection } from '@/utils/gameplay/movementRejectionDisclosure';
import {
  movementAttemptsStandUp,
  projectRosterStandUpPsr,
} from '@/utils/gameplay/standUpRules';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import {
  buildSessionVisibilityState,
  canPlayerSeeUnit,
} from '@/utils/gameplay/visibility';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import type {
  IIntentTranslationAuthorityContext,
  IntentTranslationResult,
} from './intentTranslation';

import {
  asAttackPayload,
  asMovementPayload,
  type IDeclareMovementIntentPayload,
} from './intentTranslationPayloads';

const FORBID_UNCONTROLLED_DICE_ROLL: DiceRoller = () => {
  throw new Error(
    'Uncontrolled randomness is forbidden during P2P movement translation',
  );
};

function rejectUnsupported(detail: string): IntentTranslationResult {
  return { ok: false, reason: 'unsupported-intent', detail };
}

function resolveAuthorityGrid(
  authority: IIntentTranslationAuthorityContext | undefined,
): IHexGrid | undefined {
  return authority?.grid ?? authority?.movementGrid;
}

interface IMovementContext {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unit: IUnitGameState;
  readonly payload: IDeclareMovementIntentPayload;
  readonly capability: IMovementCapability;
  readonly movementByUnit: ReadonlyMap<string, IMovementCapability>;
  readonly hasJustStood: boolean;
}

function validateMovementOnGrid(ctx: IMovementContext, grid: IHexGrid) {
  const { capability, hasJustStood, payload, session, unit } = ctx;
  return validateCommittedMovement({
    grid,
    unit,
    to: payload.to,
    facing: payload.facing,
    movementType: payload.movementType,
    capability,
    ...(payload.path !== undefined ? { path: payload.path } : {}),
    backward: payload.backward,
    backwardHexes: payload.backwardHexes,
    stayProne: payload.stayProne,
    hasJustStood,
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
  });
}

function resolveMovementRejectionDetail(
  ctx: IMovementContext,
  reason: IMovementInvalidPayload['reason'] | undefined,
  details: string | undefined,
): string {
  const rawDetail = details || 'Invalid movement';
  if (
    ctx.session.config.fogOfWar !== true ||
    !isOccupancyDisclosingMovementRejection(reason, rawDetail)
  ) {
    return rawDetail;
  }
  const { grid, session, unit } = ctx;
  const moverPlayerId = session.sideOwners?.[unit.side] ?? unit.side;
  const visibilityState = buildSessionVisibilityState(session, grid);
  const visibleUnits = Object.values(session.currentState.units).filter(
    (candidate) =>
      !candidate.destroyed &&
      (candidate.id === unit.id ||
        candidate.side === unit.side ||
        canPlayerSeeUnit(moverPlayerId, candidate.id, visibilityState)),
  );
  const visibleValidation = validateMovementOnGrid(
    ctx,
    gridWithUnitOccupants(
      grid,
      visibleUnits,
      unit,
      ctx.movementByUnit,
      session.currentState,
    ),
  );
  return visibleValidation.valid
    ? 'Movement is not legal'
    : visibleValidation.details || 'Invalid movement';
}

export function translateDeclareMovement(
  intent: IGameIntent,
  session: IGameSession,
  authority: IIntentTranslationAuthorityContext | undefined,
): IntentTranslationResult {
  const payload = asMovementPayload(intent.payload);
  if (!payload) return { ok: false, reason: 'malformed-payload' };
  if (session.currentState.phase !== GamePhase.Movement) {
    return { ok: false, reason: 'wrong-phase' };
  }
  if (!canLocalPeerControlUnit(session, intent.authorPeerId, payload.unitId)) {
    return { ok: false, reason: 'unowned-unit' };
  }
  if (session.currentState.status !== GameStatus.Active) {
    return rejectUnsupported('Game is not active');
  }

  const unit = session.currentState.units[payload.unitId];
  const sessionUnit = session.units.find(
    (entry) => entry.id === payload.unitId,
  );
  if (!unit || !sessionUnit) {
    return rejectUnsupported(`Unit '${payload.unitId}' does not exist`);
  }
  if (!hexEquals(payload.from, unit.position)) {
    return rejectUnsupported(
      'Movement origin does not match authoritative host state',
    );
  }

  const grid = resolveAuthorityGrid(authority);
  const rawCapability = authority?.movementByUnit?.get(payload.unitId);
  if (!grid || !authority?.movementByUnit || !rawCapability) {
    return rejectUnsupported('Host movement authority is unavailable');
  }

  const capability =
    resolveRuntimeMovementCapability(unit, rawCapability) ?? rawCapability;
  const ctx: IMovementContext = {
    session,
    grid,
    unit,
    payload,
    capability,
    movementByUnit: authority.movementByUnit,
    hasJustStood: hasPendingStandaloneStandUp(session, payload.unitId),
  };
  const standUpAttempt = movementAttemptsStandUp(
    unit,
    payload.movementType,
    payload.stayProne,
  );
  const standUpPsr = standUpAttempt
    ? projectRosterStandUpPsr(
        unit,
        sessionUnit,
        capability,
        'normal',
        session.config.optionalRules,
      )
    : undefined;
  const requiresStandUpDiceRoll =
    standUpPsr !== undefined &&
    standUpPsr.required &&
    standUpPsr.impossibleReason === undefined;

  const boosterArmed =
    unit.activeMASC === true || unit.activeSupercharger === true;

  // The host rolls these itself, so the events cannot be written here.
  if ((requiresStandUpDiceRoll || boosterArmed) && !authority.diceRoller) {
    const validation = validateMovementOnGrid(
      ctx,
      gridWithUnitOccupants(
        grid,
        session.currentState.units,
        unit,
        ctx.movementByUnit,
        session.currentState,
      ),
    );
    if (!validation.valid) {
      return rejectUnsupported(
        resolveMovementRejectionDetail(
          ctx,
          validation.reason,
          validation.details,
        ),
      );
    }
    if (
      requiresStandUpDiceRoll ||
      movementBoosterChecks({
        unit,
        capability,
        movementType: payload.movementType,
        mpUsed: validation.mpCost,
        heatPenalty: getHeatMovementPenalty(unit.heat),
        optionalRules: session.config.optionalRules,
      }).length > 0
    ) {
      return {
        ok: true,
        events: [],
        command: {
          kind: 'applyMovement',
          unitId: payload.unitId,
          to: payload.to,
          facing: payload.facing,
          movementType: payload.movementType,
          ...(payload.path !== undefined ? { path: payload.path } : {}),
          ...(payload.backward ? { backward: true } : {}),
          ...(payload.backwardHexes
            ? { backwardHexes: payload.backwardHexes }
            : {}),
          ...(payload.stayProne ? { stayProne: true } : {}),
        },
      };
    }
  }

  const eventCountBefore = session.events.length;
  const updatedSession = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit: authority.movementByUnit,
    unitId: payload.unitId,
    to: payload.to,
    facing: payload.facing,
    movementType: payload.movementType,
    ...(payload.path !== undefined ? { path: payload.path } : {}),
    backward: payload.backward,
    backwardHexes: payload.backwardHexes,
    stayProne: payload.stayProne,
    diceRoller: authority.diceRoller ?? FORBID_UNCONTROLLED_DICE_ROLL,
  });
  const emittedEvents = updatedSession.events.slice(eventCountBefore);
  if (
    !emittedEvents.some(
      (event) =>
        event.type === GameEventType.MovementDeclared ||
        // A unit moving on after a fall ends its move with the lock alone.
        event.type === GameEventType.MovementLocked ||
        // A failed MASC or Supercharger check: the unit stays and may replot.
        event.type === GameEventType.PSRResolved,
    )
  ) {
    const invalidPayload = emittedEvents.find(
      (event) => event.type === GameEventType.MovementInvalid,
    )?.payload as IMovementInvalidPayload | undefined;
    return rejectUnsupported(
      resolveMovementRejectionDetail(
        ctx,
        invalidPayload?.reason,
        invalidPayload?.details,
      ),
    );
  }

  return { ok: true, events: emittedEvents };
}

export function translateDeclareAttack(
  intent: IGameIntent,
  session: IGameSession,
  authority: IIntentTranslationAuthorityContext | undefined,
): IntentTranslationResult {
  const payload = asAttackPayload(intent.payload);
  if (!payload) {
    return { ok: false, reason: 'malformed-payload' };
  }

  if (session.currentState.phase !== GamePhase.WeaponAttack) {
    return { ok: false, reason: 'wrong-phase' };
  }

  if (
    !canLocalPeerControlUnit(session, intent.authorPeerId, payload.attackerId)
  ) {
    return { ok: false, reason: 'unowned-unit' };
  }

  const attacker = session.currentState.units[payload.attackerId];
  if (
    !attacker ||
    !session.units.some((unit) => unit.id === payload.attackerId)
  ) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: `Unit '${payload.attackerId}' does not exist`,
    };
  }
  if (isActivationComplete(attacker)) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: COMMITTED_DECLARATION_REASON,
    };
  }
  if (!getUnitOperability(attacker).canAct) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: `Unit '${payload.attackerId}' cannot declare attacks`,
    };
  }

  const weaponsByUnit = authority?.weaponsByUnit;
  if (!weaponsByUnit) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Host weapon authority is unavailable',
    };
  }

  const grid = resolveAuthorityGrid(authority);
  if (!grid) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Host grid authority is unavailable',
    };
  }

  if (findDuplicateWeaponIds(payload.weapons).length > 0) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Duplicate weapons cannot be declared in one attack',
    };
  }

  const weaponAttacks = buildWeaponAttacks(
    payload.weapons,
    weaponsByUnit.get(payload.attackerId) ?? [],
    payload.attackerId,
    undefined,
    { attackerUnit: attacker },
  );
  if (weaponAttacks.length !== payload.weapons.length) {
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: 'One or more declared weapons are unavailable on the attacker',
    };
  }

  const target = session.currentState.units[payload.targetId];
  if (session.config.fogOfWar === true && target?.side !== attacker.side) {
    const attackerPlayerId =
      session.sideOwners?.[attacker.side] ?? attacker.side;
    const visibilityState = buildSessionVisibilityState(session, grid);
    if (
      !canPlayerSeeUnit(attackerPlayerId, payload.targetId, visibilityState)
    ) {
      return {
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Target is not currently visible',
      };
    }
  }

  const eventCountBeforeDeclaration = session.events.length;
  let updatedSession = declareInteractiveSessionAttackGroup({
    session,
    weaponsByUnit:
      weaponsByUnit instanceof Map ? weaponsByUnit : new Map(weaponsByUnit),
    attackerId: payload.attackerId,
    targetId: payload.targetId,
    weaponIds: payload.weapons,
    grid,
    targetHex: target?.position,
  });
  const emittedEvents = updatedSession.events.slice(
    eventCountBeforeDeclaration,
  );
  const declarationEmitted = emittedEvents.some(
    (event) => event.type === 'attack_declared',
  );
  if (!declarationEmitted) {
    const invalidEvent = emittedEvents.find(
      (event) => event.type === 'attack_invalid',
    );
    const invalidPayload = invalidEvent?.payload as
      | IAttackInvalidPayload
      | undefined;
    return {
      ok: false,
      reason: 'unsupported-intent',
      detail: invalidPayload?.details || 'Attack declaration is not valid',
    };
  }

  updatedSession = {
    ...updatedSession,
    events: [
      ...updatedSession.events,
      createAttackLockedEvent(
        updatedSession.id,
        updatedSession.events.length,
        session.currentState.turn,
        payload.attackerId,
      ),
    ],
  };

  return {
    ok: true,
    events: updatedSession.events.slice(eventCountBeforeDeclaration),
  };
}
