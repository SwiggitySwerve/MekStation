/**
 * The events for each thing a slide ran into (`planSlide`). A fuel tank, a
 * building without a construction factor and a unit in a flyer's way only stop
 * the unit in front of them.
 */
import { resolveEdge } from '@/simulation/ai/RetreatAI';
import {
  type Facing,
  FiringArc,
  GamePhase,
  type IGameSession,
  type IHexCoordinate,
  type IPhysicalDisplacement,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { ISlideBattle } from './gameSessionSlideBattle';

import { hexagonOf } from './boardShape';
import { strikeInfantry } from './buildingCollapse';
import { skillsInBattle } from './crewSeats';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitStuckEvent,
} from './gameEvents';
import { buildUnitDestroyedEventOnce } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import { breakRoof, fallWithRoof } from './gameSessionRoofLanding';
import {
  appendCharge,
  appendShove,
  strikerFor,
} from './gameSessionSlideCharge';
import { appendVehicleEvents } from './gameSessionSlideDamage';
import { arcToward, slideKindOf } from './gameSessionSlideUnits';
import { strikeWall, vehicleSideToward } from './gameSessionSlideWall';
import {
  emitMotiveDamage,
  emitVehicleForcedLanding,
} from './gameSessionVehicleAttackResolution';
import { hexNeighbor } from './hexMath';
import { applyMotiveDamageToState } from './motiveDamage';
import { fallDropBetween } from './movement/fallDrop';
import { type SlideConsequence } from './movement/skidSlide';
import { splitPhysicalDamageIntoClusters } from './physicalAttacks/physicalHitTable';
import { appendUnitFall, unitMass } from './unitFall';
import { appendUnitRetreat } from './unitRetreat';
import { sideslipCrash } from './vehicleAirborneCrash';

export interface ISlideContext {
  readonly shoves: ReadonlyMap<string, readonly IPhysicalDisplacement[]>;
  /** The way the unit slides and the hexes it moved before. */
  readonly direction: Facing;
  readonly hexesBefore: number;
  readonly crashHexes: number;
  /** The units this slide rolled a charge against. */
  readonly charged: ReadonlySet<string>;
}

/** Record one thing the slide ran into. */
export function applyConsequence(
  session: IGameSession,
  battle: ISlideBattle,
  consequence: SlideConsequence,
  context: ISlideContext,
): IGameSession {
  const { unitId, d6Roller } = battle;
  const strike = strikerFor(battle);
  const self = () => session.currentState.units[unitId]!;

  switch (consequence.type) {
    case 'board_edge':
      return appendPushedOff(session, unitId);
    case 'higher_ground':
      return strike(
        session,
        unitId,
        consequence.groups,
        // A 'Mech takes it on the front (TWGameManager.java:4985-4997).
        slideKindOf(self()) === 'mek'
          ? FiringArc.Front
          : arcToward(self(), consequence.hex),
      );
    case 'skid_damage':
      return strike(session, unitId, consequence.groups, FiringArc.Front);
    case 'prohibited_terrain': {
      const struck = strike(
        session,
        unitId,
        consequence.groups,
        FiringArc.Front,
      );
      return consequence.sinks
        ? appendSinking(struck, unitId)
        : appendImmobilized(struck, battle);
    }
    case 'fall': {
      // A 'Mech takes a second fall, down the drop (TWGameManager.java:5040).
      if (slideKindOf(self()) === 'mek') {
        return appendSlideFall(session, battle, consequence, context);
      }
      // Tonnage/10 for each level fallen and one more, on a random side.
      const damage =
        Math.round(unitMass(self(), session.units) / 10) *
        (consequence.levels + 1);
      const side = itemAt(
        [
          FiringArc.Front,
          FiringArc.Right,
          FiringArc.Right,
          FiringArc.Rear,
          FiringArc.Left,
          FiringArc.Left,
        ],
        d6Roller() - 1,
      );
      return strike(
        session,
        unitId,
        splitPhysicalDamageIntoClusters(damage),
        side,
      );
    }
    case 'roof': {
      const { hex } = consequence;
      const under = { unitId, hex, grid: battle.grid, d6Roller };
      const broken = breakRoof(session, under);
      if (!broken) return session;
      const unit = broken.session.currentState.units[unitId]!;
      if (unit.destroyed) return broken.session;
      if (slideKindOf(unit) === 'mek') {
        return appendUnitFall(broken.session, fallWithRoof(broken, under));
      }
      // A vehicle takes no harm from one level (TWGameManager.java:24980-24985).
      if (broken.floors < 2) return broken.session;
      const fall = { type: 'fall', hex, levels: broken.floors } as const;
      return applyConsequence(broken.session, battle, fall, context);
    }
    case 'air_crash': {
      const side = vehicleSideToward(self(), context.direction);
      return appendVehicleEvents(session, battle, (params, vehicle, output) =>
        emitVehicleForcedLanding(params, vehicle, output, (flight, struck) =>
          sideslipCrash(flight, struck, context.crashHexes, side),
        ),
      );
    }
    case 'run_over':
      return strikeInfantry(
        session,
        {
          targetId: consequence.unitId,
          sourceId: unitId,
          groups: [consequence.damage],
        },
        d6Roller,
        battle.grid,
      );
    case 'wall':
      return strikeWall(session, battle, consequence, context.direction);
    case 'bogged_down':
      return appendEvent(
        session,
        createUnitStuckEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: GamePhase.Movement,
          unitId,
        }),
      );
    case 'avoided':
      return consequence.targetNumber === undefined
        ? session
        : appendAvoidRoll(session, consequence);
    case 'charge': {
      const shove = context.shoves.get(consequence.unitId);
      return appendCharge(session, battle, consequence, context, shove);
    }
    case 'displace': {
      // A charge event already carries the push of a unit it rolled against.
      if (context.charged.has(consequence.unitId)) return session;
      return appendShove(session, battle, consequence.unitId, {
        roll: 0,
        toHitNumber: 0,
        hit: false,
        displacements: context.shoves.get(consequence.unitId) ?? [],
      });
    }
    default:
      // The other buildings and a unit in a flyer's way only stop it.
      return session;
  }
}

/**
 * A unit that slid off the board. MegaMek counts it with the units that
 * retreated, not with the destroyed (Game.java:2288-2294), so it leaves as one.
 */
function appendPushedOff(session: IGameSession, unitId: string): IGameSession {
  const unit = session.currentState.units[unitId]!;
  const edge = resolveEdge(
    { retreatEdge: 'nearest' },
    unit.position,
    hexagonOf(session.config.mapRadius),
  );
  return unit.destroyed || !edge
    ? session
    : appendUnitRetreat(
        session,
        unitId,
        edge,
        GamePhase.Movement,
        'pushed_off',
      );
}

function appendSlideFall(
  session: IGameSession,
  { unitId, grid, d6Roller }: ISlideBattle,
  {
    hex: into,
    levels,
  }: { readonly hex: IHexCoordinate; readonly levels: number },
  { direction }: ISlideContext,
): IGameSession {
  const unit = session.currentState.units[unitId]!;
  if (unit.destroyed) return session;
  // The unit already lies in the lower hex; the drop is from the one before.
  const from = hexNeighbor(into, ((direction + 3) % 6) as Facing);
  return appendUnitFall(session, {
    unitId,
    pilotingTarget: skillsInBattle(session, unitId).piloting ?? 5,
    // Off or onto a roof, the hexes alone do not tell how far.
    drop: {
      waterDepth: fallDropBetween(grid, from, into)?.waterDepth ?? 0,
      height: levels,
    },
    d6Roller,
    grid,
    reason: 'skid',
  });
}

function appendSinking(session: IGameSession, unitId: string): IGameSession {
  const destroyed = buildUnitDestroyedEventOnce(session.events, {
    gameId: session.id,
    sequence: session.events.length,
    turn: session.currentState.turn,
    phase: GamePhase.Movement,
    unitId,
    cause: 'damage',
    options: { killerUnitId: unitId },
  });
  return destroyed ? appendEvent(session, destroyed) : session;
}

function appendImmobilized(
  session: IGameSession,
  battle: ISlideBattle,
): IGameSession {
  return appendVehicleEvents(session, battle, (_params, vehicle, output) => {
    const wrecked = {
      dice: [0, 0] as const,
      roll: 0,
      severity: 'immobilized' as const,
      mpPenalty: 0,
      immobilized: true,
    };
    if (!vehicle.motive.immobilized) {
      emitMotiveDamage(
        battle.unitId,
        wrecked,
        vehicle.motive,
        applyMotiveDamageToState(vehicle.motive, wrecked),
        output,
      );
    }
    return undefined;
  });
}

function appendAvoidRoll(
  session: IGameSession,
  {
    unitId,
    targetNumber = 0,
    roll = 0,
  }: Extract<SlideConsequence, { type: 'avoided' }>,
): IGameSession {
  const { turn } = session.currentState;
  const phase = GamePhase.Movement;
  const skill = skillsInBattle(session, unitId).piloting ?? 5;
  const reason = 'Avoiding collision';
  const triggered = appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId,
      reason,
      additionalModifier: 0,
      triggerSource: 'skid',
      basePilotingSkill: skill,
    }),
  );
  return appendEvent(
    triggered,
    createPSRResolvedEvent({
      gameId: session.id,
      sequence: triggered.events.length,
      turn,
      phase,
      unitId,
      reason,
      targetNumber,
      roll,
      modifiers: targetNumber - skill,
      passed: true,
    }),
  );
}
