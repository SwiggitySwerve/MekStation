/**
 * Single owner of battle missions: what the opening records for one, who holds
 * a control point, what the points pay and who has won.
 *
 * MegaMek 48fcb2f64 server/totalWarfare/ObjectiveResolutionHandler.java gives
 * control (`leadingSide`, `isEligibleToControl`), the turns a point must be held
 * in a row (HOLD) and the victory points of paired points (STANDARD). A base is
 * worth its points to whoever controls it when the battle ends (RAID,
 * ObjectiveScoringScheme.java). MekHQ e7adc2c6f scenario templates ask 66
 * percent of a force or a convoy to get through, and a crippled unit that leaves
 * does not count as having broken through. "Convoy Interdiction.json" asks the
 * other side to destroy 75 percent of the convoy.
 *
 * MekStation's own choices: the control radius is one hex, a base is secured
 * after two turns, and a secured base or a settled way out ends the battle at
 * once, as MegaMek's sudden death option does.
 */
import type {
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  IBattleMission,
  IBattleMissionSetting,
  MissionSide,
} from '@/types/scenario/BattleMission';
import type {
  IObjectiveMarker,
  IObjectiveOutcome,
  ObjectiveSide,
} from '@/types/scenario/ScenarioInterfaces';

import { GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { deriveTargetIsAirborne } from '../combatAirborne';
import { CONVOY_TRUCK } from '../convoy/convoy';
import { isUnitCrippled } from '../crippledUnit';
import { OPPONENT_DEPLOY_ROW, PLAYER_DEPLOY_ROW } from '../deployRows';
import { hasReinforcementsComing } from '../gameState/reinforcementState';
import { coordToKey, hexDistance, hexesInRange, keyToCoord } from '../hexMath';
import { hasReachedEdge } from '../mapEdge';
import { unitsPresent } from '../transport/passengers';
import { hasReachedTurnLimit } from '../turnLimitOutcome';
import { isRepresentedUnitImmobile } from '../unitImmobility';
import { getUnitOperability } from '../unitOperability';
import { clearHexNearest } from './clearHex';
import { exitsNeeded } from './missionExit';

export const CONTROL_RADIUS = 1;
const BASE_HOLD_TURNS = 2;
const EXIT_PERCENT = 66;
/** More than the 25 percent an interdiction may let through. */
const INTERDICTED_EXIT_PERCENT = 26;

const otherSide = (side: MissionSide): MissionSide =>
  side === 'player' ? 'opponent' : 'player';

/** The board edge opposite a side's deployment row. */
export function farEdge(side: MissionSide): 'north' | 'south' {
  return side === 'player' ? 'north' : 'south';
}

/** Points sit three fifths of the way from the middle to a side's own row. */
function pointRow(side: MissionSide, radius: number): number {
  const row =
    side === 'player'
      ? Math.min(PLAYER_DEPLOY_ROW, radius)
      : Math.max(OPPONENT_DEPLOY_ROW, -radius);
  return Math.round(row * 0.6);
}

function pointMarker(
  id: string,
  coord: IHexCoordinate,
  owner: MissionSide,
  holdTurnsRequired: number,
): IObjectiveMarker {
  return {
    id,
    hexKey: coordToKey(coord),
    objectiveType: holdTurnsRequired > 0 ? 'defend' : 'capture',
    owningSide: owner,
    // A base starts in its owner's hands; a control point has to be taken.
    controlSide: holdTurnsRequired > 0 ? owner : 'neutral',
    controlRule: 'majority',
    holdTurnsRequired,
    holdProgress: 0,
  };
}

function missionPoints(
  { kind, attacker }: IBattleMissionSetting,
  grid: IHexGrid,
): IObjectiveMarker[] {
  const { radius } = grid.config;
  const taken = new Set<string>();
  const place = (side: MissionSide, across: number) => {
    const r = pointRow(side, radius);
    const coord = clearHexNearest(
      grid,
      { q: Math.round(across - r / 2), r },
      taken,
    );
    if (coord) taken.add(coordToKey(coord));
    return coord;
  };
  if (kind === 'base') {
    const defender = otherSide(attacker);
    const coord = place(defender, 0);
    return coord ? [pointMarker('base', coord, defender, BASE_HOLD_TURNS)] : [];
  }
  if (kind !== 'control_points') return [];
  const across = Math.max(1, Math.round(radius / 2));
  return (['player', 'opponent'] as const).flatMap((side) =>
    [-across, across].flatMap((offset, index) => {
      const coord = place(side, offset);
      return coord
        ? [pointMarker(`${side}-point-${index + 1}`, coord, side, 0)]
        : [];
    }),
  );
}

/** What the opening of a battle records for a mission; nothing without one. */
export function battleMissionOpening(
  setting: IBattleMissionSetting | null | undefined,
  grid: IHexGrid,
  units: readonly {
    readonly id: string;
    readonly side: GameSide;
    readonly unitRef: string;
  }[],
): {
  readonly mission?: IBattleMission;
  readonly objectives?: Record<string, IObjectiveMarker>;
} {
  if (!setting) return {};
  const { kind, attacker, convoy } = setting;
  const points = missionPoints(setting, grid);
  if (points.length > 0) {
    return {
      mission: { kind, attacker },
      objectives: Object.fromEntries(points.map((p) => [p.hexKey, p])),
    };
  }
  const own = units.filter((unit) => `${unit.side}` === attacker);
  const leaving =
    kind === 'convoy'
      ? own.filter(({ id, unitRef }) =>
          convoy ? convoy.includes(id) : unitRef === CONVOY_TRUCK,
        )
      : own;
  // A convoy without a truck would be won before it starts.
  if (leaving.length === 0) return {};
  return {
    mission: {
      kind,
      attacker,
      exit: {
        edge: farEdge(attacker),
        percent:
          kind === 'convoy' && !convoy
            ? INTERDICTED_EXIT_PERCENT
            : EXIT_PERCENT,
        unitIds: leaving.map(({ id }) => id),
      },
    },
  };
}

/** What the opening adds to the battle's first state. */
export function seedBattleMission(
  mission: IBattleMission | undefined,
  units: Readonly<Record<string, IUnitGameState>>,
): Pick<IGameState, 'mission' | 'victoryPoints'> {
  if (!mission) return {};
  return {
    mission: {
      ...mission,
      // Old damage a campaign unit brings along does not keep it from counting.
      crippledAtStart: Object.values(units)
        .filter(isUnitCrippled)
        .map(({ id }) => id),
    },
    ...(mission.kind === 'control_points'
      ? { victoryPoints: { player: 0, opponent: 0 } }
      : {}),
  };
}

/** Who may hold a point (`isEligibleToControl`). */
export function canHoldPoint(unit: IUnitGameState): boolean {
  const vehicle =
    unit.combatState?.kind === 'vehicle' ? unit.combatState.state : undefined;
  return (
    getUnitOperability(unit).onField &&
    !unit.prone &&
    !isRepresentedUnitImmobile(unit) &&
    vehicle?.motive.immobilized !== true &&
    vehicle?.motionType !== GroundMotionType.VTOL &&
    deriveTargetIsAirborne(unit) !== true &&
    !isUnitCrippled(unit)
  );
}

/**
 * One End Phase at a point. The side with more units in reach controls it and a
 * tie leaves it to nobody. A point nobody stands at stays as it was, and so does
 * its count (`retainedHolder`, `pauseHoldCounter`).
 */
export function advanceMajorityControl(
  marker: IObjectiveMarker,
  state: IGameState,
): IObjectiveMarker {
  const hex = keyToCoord(marker.hexKey);
  const present = Object.values(state.units).filter(
    (unit) =>
      hexDistance(unit.position, hex) <= CONTROL_RADIUS && canHoldPoint(unit),
  );
  if (present.length === 0) return marker;
  const player = present.filter(({ side }) => side === GameSide.Player).length;
  const opponent = present.length - player;
  const controlSide: ObjectiveSide =
    player === opponent ? 'neutral' : player > opponent ? 'player' : 'opponent';
  const counts =
    marker.holdTurnsRequired > 0 &&
    controlSide !== 'neutral' &&
    controlSide !== marker.owningSide;
  return {
    ...marker,
    controlSide,
    holdProgress: !counts
      ? 0
      : controlSide === marker.controlSide
        ? marker.holdProgress + 1
        : 1,
  };
}

/**
 * Victory points of one End Phase (`awardStandardControlVictoryPoints`): 1 for a
 * point of your own and one of the enemy's, 2 for every point on the board.
 */
export function pointsThisTurn(
  objectives: Readonly<Record<string, IObjectiveMarker>>,
  side: MissionSide,
): number {
  const markers = Object.values(objectives);
  const held = markers.filter(({ controlSide }) => controlSide === side);
  if (markers.length > 1 && held.length === markers.length) return 2;
  return held.some(({ owningSide }) => owningSide === side) &&
    held.some(({ owningSide }) => owningSide === otherSide(side))
    ? 1
    : 0;
}

/** The edge a unit has to leave over; undefined when the mission needs no such thing. */
export function missionExitEdge(
  { mission }: Pick<IGameState, 'mission'>,
  unitId: string,
): 'north' | 'south' | undefined {
  return mission?.exit?.unitIds.includes(unitId)
    ? mission.exit.edge
    : undefined;
}

/** The hexes a way out leaves from. */
export function missionExitHexes(
  edge: 'north' | 'south',
  radius: number,
): readonly IHexCoordinate[] {
  return hexesInRange({ q: 0, r: 0 }, radius).filter((hex) =>
    hasReachedEdge(hex, edge, radius),
  );
}

/** How a way out stands: who is through, who still can be, how many it takes. */
export function exitProgress(
  state: Pick<IGameState, 'mission' | 'units' | 'passengers'>,
): {
  readonly through: number;
  readonly possible: number;
  readonly needed: number;
} {
  const { mission } = state;
  const exit = mission?.exit;
  if (!exit) return { through: 0, possible: 0, needed: 0 };
  const present = unitsPresent(state);
  const units = exit.unitIds.flatMap((id) => present[id] ?? []);
  // MekHQ counts crippled units out for a breakthrough only.
  const counts = (unit: IUnitGameState) =>
    mission.kind === 'convoy' ||
    mission.crippledAtStart.includes(unit.id) ||
    !isUnitCrippled(unit);
  const through = units.filter(
    (unit) =>
      unit.hasRetreated === true &&
      // A squad carried off went nowhere of its own (TWGameManager.java:6428-6432).
      unit.capturedBy === undefined &&
      unit.retreatTargetEdge === exit.edge &&
      counts(unit),
  ).length;
  const onTheWay = units.filter(
    (unit) => getUnitOperability(unit).onField && counts(unit),
  ).length;
  return {
    through,
    possible: through + onTheWay,
    needed: exitsNeeded(exit),
  };
}

const won = (side: MissionSide | 'draw'): IObjectiveOutcome => ({
  decided: true,
  winningSide:
    side === 'draw'
      ? 'draw'
      : side === 'player'
        ? GameSide.Player
        : GameSide.Opponent,
  reason: 'objective',
  objectiveType: 'mission',
});

function higherScore(
  points: Readonly<Record<MissionSide, number>>,
): MissionSide | 'draw' {
  if (points.player === points.opponent) return 'draw';
  return points.player > points.opponent ? 'player' : 'opponent';
}

/**
 * Who has won the mission. Null while it is open, and when the mission leaves
 * the result to the last side standing.
 */
export function evaluateBattleMission(
  state: IGameState,
  turnLimit: number,
): IObjectiveOutcome | null {
  const { mission } = state;
  if (!mission) return null;
  const { kind, attacker } = mission;
  const defender = otherSide(attacker);
  const gone = (side: MissionSide) =>
    !hasReinforcementsComing(state, side) &&
    !Object.values(state.units).some(
      (unit) => `${unit.side}` === side && getUnitOperability(unit).onField,
    );
  const atLimit = hasReachedTurnLimit(state, turnLimit);

  if (mission.exit) {
    const { through, possible, needed } = exitProgress(state);
    if (through >= needed) return won(attacker);
    if (possible < needed) return won(defender);
    // Nobody is left to stop those still on their way.
    if (gone(defender)) return won(attacker);
    return atLimit ? won(defender) : null;
  }

  if (kind === 'control_points') {
    const score = higherScore(
      state.victoryPoints ?? { player: 0, opponent: 0 },
    );
    if (atLimit) return won(score);
    // A level tally goes to the side left standing (VictoryHelper.java:162-184).
    return (gone('player') || gone('opponent')) && score !== 'draw'
      ? won(score)
      : null;
  }

  const base = Object.values(state.objectives ?? {})[0];
  if (!base) return null;
  if (
    base.controlSide === attacker &&
    base.holdProgress >= base.holdTurnsRequired
  )
    return won(attacker);
  if (!atLimit || gone('player') || gone('opponent')) return null;
  return won(base.controlSide === 'neutral' ? 'draw' : base.controlSide);
}
