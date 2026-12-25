import type { BotPlayer } from '@/simulation/ai/BotPlayer';
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { homingGunsLast } from '@/simulation/ai/AITagMarks';
import { openingOf } from '@/simulation/ai/AIUnitProjection';
import { placeOf } from '@/utils/gameplay/aerospace/flightAttack';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { isHeldByChainWhip } from '@/utils/gameplay/chainWhipHold';
import {
  type D6Roller,
  defaultD6Roller,
  roll2d6,
} from '@/utils/gameplay/diceTypes';
import { createUnitRetreatedEvent } from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  lockMovement,
  lockAttack,
  lockHeldFire,
  resolveAllPhysicalAttacks,
} from '@/utils/gameplay/gameSession';
import {
  isActivationComplete,
  phaseAlternation,
  sideActingOrder,
} from '@/utils/gameplay/gameSessionActivation';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { sessionFireChoice } from '@/utils/gameplay/sessionThroughFlight';
import { entryAt } from '@/utils/indexed';

import { withAbandonedUnits } from './aiAbandon';
import { withArtilleryOrder } from './aiArtillery';
import { declareAuthoritativeAIAttack } from './aiAttackDeclaration';
import { holdsFireToLeave } from './aiHoldFire';
import { sparedBy } from './aiHonor';
import { executeAuthoritativeAIMovement } from './aiMovementResolution';
import {
  declareAIAntiMekOrder,
  declareAIPhysicalAttack,
} from './aiPhysicalAttack';
import { chooseShelterFire, declareShelterFire } from './aiShelterFire';
import { toAIUnitState } from './GameEngine.helpers';
import { canUnitAct, canUnitBeTargeted } from './GameEngine.phaseGuards';
import { withRetreats } from './GameEngine.retreat';
import { physicalContextByUnit } from './InteractiveSession.resolvers';

/**
 * Every unit in the order it acts in this phase, one a side in turn, the side
 * the initiative put first leading. Units that cannot act are in it too.
 */
function turnOrder({ currentState }: IGameSession): readonly string[] {
  const units = Object.values(currentState.units);
  return phaseAlternation(
    currentState,
    ...sideActingOrder(currentState).map((side) =>
      units.filter((unit) => unit.side === side).map(({ id }) => id),
    ),
  );
}

export function runMovementPhase(
  session: IGameSession,
  grid: IHexGrid,
  botPlayer: BotPlayer,
  weaponsByUnit: Map<string, readonly IWeapon[]>,
  movementByUnit: Map<string, IMovementCapability>,
  gunneryByUnit: Map<string, number>,
  d6Roller?: D6Roller,
): IGameSession {
  // Before any movement, so a crippled unit already heads for its edge.
  let updatedSession = withAbandonedUnits(withRetreats(session, botPlayer), {
    grid,
    movementByUnit,
    d6Roller,
  });

  for (const unitId of turnOrder(updatedSession)) {
    const unit = entryAt(updatedSession.currentState.units, unitId);
    if (unit.destroyed) {
      updatedSession = lockMovement(updatedSession, unitId);
      continue;
    }
    if (
      !canUnitAct(unit) ||
      swarmHostId(unit) !== undefined ||
      isHeldByChainWhip(unit)
    )
      continue;

    const rawCap = movementByUnit.get(unitId) ?? {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };
    const cap = resolveRuntimeMovementCapability(unit, rawCap) ?? rawCap;

    updatedSession = executeAuthoritativeAIMovement({
      session: updatedSession,
      movementByUnit,
      grid: gridWithUnitOccupants(
        grid,
        updatedSession.currentState.units,
        unit,
        movementByUnit,
        updatedSession.currentState,
      ),
      unitId,
      unit,
      capability: cap,
      botPlayer,
      weaponsByUnit,
      gunneryByUnit,
      handleGoProne: true,
      d6Roller,
    });

    // Emit UnitRetreated once the unit reaches its declared retreat edge.
    const postMoveUnit = updatedSession.currentState.units[unitId];
    if (
      postMoveUnit &&
      !postMoveUnit.destroyed &&
      !isInFlight(postMoveUnit) &&
      !postMoveUnit.hasEjected &&
      postMoveUnit.isRetreating &&
      !postMoveUnit.hasRetreated &&
      postMoveUnit.retreatTargetEdge
    ) {
      if (
        hasReachedEdge(
          postMoveUnit.position,
          postMoveUnit.retreatTargetEdge,
          updatedSession.config.mapRadius,
        )
      ) {
        const sequence = updatedSession.events.length;
        const { turn, phase } = updatedSession.currentState;
        updatedSession = appendEvent(
          updatedSession,
          createUnitRetreatedEvent(
            updatedSession.id,
            sequence,
            turn,
            phase,
            unitId,
            postMoveUnit.retreatTargetEdge,
          ),
        );
      }
    }
  }

  return updatedSession;
}

/** AI view of every unit; gunnery defaults to 4 and weapons to none. */
function toAIStates(
  session: IGameSession,
  weapons: ReadonlyMap<string, readonly IWeapon[]>,
  gunnery: ReadonlyMap<string, number>,
) {
  const opening = openingOf(session.units);
  return Object.entries(session.currentState.units).map(([id, unit]) =>
    toAIUnitState(unit, weapons.get(id) ?? [], gunnery.get(id) ?? 4, {
      opening,
    }),
  );
}

export function runAttackPhase(
  session: IGameSession,
  botPlayer: BotPlayer,
  weaponsByUnit: Map<string, readonly IWeapon[]>,
  gunneryByUnit: Map<string, number>,
  // Wave 8 PR-K5: optional grid for indirect-fire LOS + spotter election.
  // When omitted, the bot's attack-phase loop behaves identically to its
  // pre-K5 contract — no indirect-fire dispatch.
  grid?: IHexGrid,
  optionalRules?: readonly string[],
  /** What the leg and swarm attacks of infantry roll on. */
  skills?: {
    readonly pilotingByUnit: ReadonlyMap<string, number>;
    readonly tonnageByUnit?: ReadonlyMap<string, number>;
  },
  movementByUnit?: ReadonlyMap<string, IMovementCapability>,
): IGameSession {
  // Again: falls, fires and mines may have crippled a unit since.
  let updatedSession = withRetreats(session, botPlayer);

  const allAIUnits = toAIStates(updatedSession, weaponsByUnit, gunneryByUnit);

  for (const unitId of homingGunsLast(
    turnOrder(updatedSession),
    (id) => updatedSession.currentState.units[id],
  )) {
    const unit = entryAt(updatedSession.currentState.units, unitId);
    if (isActivationComplete(unit)) continue;
    const antiMekTurn = {
      session: updatedSession,
      unit,
      weaponsByUnit,
      gunneryByUnit,
      pilotingByUnit: skills?.pilotingByUnit ?? new Map<string, number>(),
      tonnageByUnit: skills?.tonnageByUnit,
      grid,
    };
    if (unit.destroyed || swarmHostId(unit) !== undefined) {
      const letGo = canUnitAct(unit)
        ? declareAIAntiMekOrder(antiMekTurn, [], null)
        : null;
      updatedSession = lockAttack(letGo ?? updatedSession, unitId);
      continue;
    }
    if (!canUnitAct(unit)) continue;
    if (holdsFireToLeave({ ...updatedSession, grid, movementByUnit }, unitId)) {
      updatedSession = lockHeldFire(updatedSession, unitId);
      continue;
    }

    const spared = sparedBy(updatedSession, unit.side);
    const weapons = weaponsByUnit.get(unitId) ?? [];
    const gunnery = gunneryByUnit.get(unitId) ?? 4;
    // An aircraft fires, and is fired at, where it passes.
    const { session: shown, mayTarget } = sessionFireChoice(
      updatedSession,
      unitId,
    );
    const shownUnits = shown.currentState.units;
    const aiUnit = toAIUnitState(entryAt(shownUnits, unitId), weapons, gunnery);
    const enemies = allAIUnits
      .filter((a) => {
        const target = entryAt(updatedSession.currentState.units, a.unitId);
        return (
          canUnitBeTargeted(target) &&
          target.side !== unit.side &&
          !spared.has(a.unitId) &&
          mayTarget(a.unitId)
        );
      })
      .map((a) => ({ ...a, ...placeOf(entryAt(shownUnits, a.unitId)) }));

    const shooter = withAttackSight(aiUnit, enemies, grid, {
      currentState: shown.currentState,
      events: updatedSession.events,
      rosterUnits: updatedSession.units,
      environmentalConditions: updatedSession.config.environmentalConditions,
      optionalRules: optionalRules ?? updatedSession.config.optionalRules,
    });
    const atkEvt =
      grid === undefined
        ? botPlayer.playAttackPhase(shooter, enemies)
        : botPlayer.playAttackPhase(shooter, enemies, undefined, grid);
    const antiMek = declareAIAntiMekOrder(
      antiMekTurn,
      Object.values(updatedSession.currentState.units).filter(
        (target) =>
          canUnitBeTargeted(target) &&
          target.side !== unit.side &&
          !spared.has(target.id),
      ),
      atkEvt,
    );
    if (antiMek) {
      updatedSession = lockAttack(antiMek, unitId);
      continue;
    }
    const shelling = chooseShelterFire({
      session: updatedSession,
      grid,
      unit,
      weapons,
      shooter,
      enemies,
      botPlayer,
      attack: atkEvt,
    });
    if (shelling && grid) {
      updatedSession = declareShelterFire(
        updatedSession,
        shelling,
        weapons,
        grid,
      );
      continue;
    }
    if (atkEvt) {
      updatedSession = declareAuthoritativeAIAttack({
        session: updatedSession,
        attackerId: unitId,
        attackEvent: atkEvt,
        weaponsByUnit,
        grid,
        optionalRules,
        compactRedundantEnrichment: true,
      });
    }
    const shelled = grid
      ? withArtilleryOrder({
          session: updatedSession,
          unitId,
          weapons,
          weaponsByUnit,
          grid,
          known: updatedSession.currentState.units,
        })
      : updatedSession;
    const fires = atkEvt || shelled !== updatedSession;
    updatedSession = (fires ? lockAttack : lockHeldFire)(shelled, unitId);
  }

  return updatedSession;
}

/** Run autonomous physical attack declarations and resolution. */
export function runPhysicalAttackPhase(input: {
  readonly session: IGameSession;
  readonly botPlayer: BotPlayer;
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly gunneryByUnit: Map<string, number>;
  readonly pilotingByUnit: Map<string, number>;
  readonly tonnageByUnit?: ReadonlyMap<string, number>;
  readonly d6Roller?: D6Roller;
  readonly grid?: IHexGrid;
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
}): IGameSession {
  const {
    session,
    botPlayer,
    weaponsByUnit,
    gunneryByUnit,
    pilotingByUnit,
    d6Roller = defaultD6Roller,
    grid,
  } = input;
  let updatedSession = withRetreats(session, botPlayer);

  const allAIUnits = toAIStates(updatedSession, weaponsByUnit, gunneryByUnit);

  for (const unitId of turnOrder(updatedSession)) {
    const unit = entryAt(updatedSession.currentState.units, unitId);
    if (isActivationComplete(unit)) continue;
    if (!canUnitAct(unit)) continue;
    if (
      holdsFireToLeave(
        { ...updatedSession, grid, movementByUnit: input.movementByUnit },
        unitId,
      )
    )
      continue;

    updatedSession = declareAIPhysicalAttack({
      session: updatedSession,
      unit,
      enemies: allAIUnits.filter((a) => {
        const target = entryAt(updatedSession.currentState.units, a.unitId);
        return canUnitBeTargeted(target) && target.side !== unit.side;
      }),
      botPlayer,
      weaponsByUnit,
      gunneryByUnit,
      pilotingByUnit,
      tonnageByUnit: input.tonnageByUnit,
      grid,
      movementByUnit: input.movementByUnit,
    });
  }

  // Build the per-attacker context map for resolution.
  const contextMap = physicalContextByUnit(
    updatedSession,
    input.tonnageByUnit,
    pilotingByUnit,
    grid,
    weaponsByUnit,
  );
  // Per `add-quick-resolve-monte-carlo`: thread the seeded roller into
  // physical-attack resolution so Monte Carlo batches stay deterministic.
  updatedSession = resolveAllPhysicalAttacks(
    updatedSession,
    contextMap,
    () => roll2d6(d6Roller),
    grid,
  );

  return updatedSession;
}
