/**
 * The "Cripple enemy force" victory condition: a side loses once the chosen
 * share of its units is off the field or crippled (`isUnitCrippled`). Every
 * side is judged alike, at the moments elimination is judged.
 */
import type {
  GameSide,
  IGameConfig,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { IObjectiveOutcome } from '@/types/scenario/ScenarioInterfaces';

import { sidesStanding } from '../battleSides';
import { isUnitCrippled } from '../crippledUnit';
import { unitsPresent } from '../transport/passengers';
import { getUnitOperability } from '../unitOperability';
import { missionGoal } from './battleMissionText';
import { crippleThreshold } from './crippleCondition';
import { customVictoryGoal } from './customVictory';

/** What decides a battle, for its screen: a short label and the full rule. */
export function battleGoal(
  state: Pick<
    IGameState,
    | 'crippleVictory'
    | 'customVictory'
    | 'mission'
    | 'objectives'
    | 'pointsAtOpening'
    | 'retreatVictory'
    | 'units'
    | 'victoryPoints'
  >,
  turnLimit: number,
  viewer?: `${GameSide}`,
): {
  readonly label: string;
  readonly detail: string;
  readonly summary?: string;
} {
  const mission = state.mission && missionGoal(state, state.mission, viewer);
  const share = state.crippleVictory?.threshold;
  const custom = state.customVictory && customVictoryGoal(state.customVictory);
  const [label, detail, summary] = mission
    ? [mission.label, mission.detail]
    : custom
      ? [custom.label, custom.detail]
      : Object.keys(state.objectives ?? {}).length > 0
        ? ['Objective', 'The scenario objective decides the battle.']
        : share !== undefined
          ? [
              `Cripple ${share}%`,
              `A side loses once ${share}% of its units are crippled, destroyed or gone.`,
            ]
          : state.retreatVictory
            ? [
                'Force Retreat',
                'A side loses once all of its units are withdrawing, destroyed or gone.',
              ]
            : [
                'Destroy All',
                'The last side with a unit on the field wins.',
                'Last side standing',
              ];
  if (turnLimit <= 0) return { label, detail };
  return {
    ...(summary && !state.pointsAtOpening
      ? { summary: `${summary} or draw at timeout.` }
      : {}),
    // A no-break space: a narrow screen must not leave "Turns" on its own.
    label: `${label} · ${turnLimit}\u00a0Turns`,
    detail: `${detail} After turn ${turnLimit} ${
      mission
        ? mission.atLimit
        : state.pointsAtOpening
          ? 'the side that dealt more damage wins; equal damage is a draw'
          : 'the battle is a draw'
    }.`,
  };
}

/** What the opening adds to the battle's first state. */
export function seedCrippleVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
  units: Readonly<Record<string, IUnitGameState>>,
): Pick<IGameState, 'crippleVictory'> {
  const threshold = crippleThreshold(conditions);
  if (threshold === undefined) return {};
  return {
    crippleVictory: {
      threshold,
      // A campaign unit can deploy with old damage. The enemy has not crippled
      // it in this battle, so it counts only once it is off the field.
      crippledAtStart: Object.values(units)
        .filter(isUnitCrippled)
        .map(({ id }) => id),
    },
  };
}

/**
 * The side that has not lost by the condition while every other standing side
 * has; a draw when they all have. Null while two or more have not, and once
 * fewer than two sides stand: that is elimination.
 */
export function lastSideHolding(
  state: Pick<IGameState, 'units'>,
  hasLost: (side: GameSide) => boolean,
): GameSide | 'draw' | null {
  const sides = sidesStanding(state);
  if (sides.length < 2) return null;
  const [side, ...others] = sides.filter((each) => !hasLost(each));
  return others.length > 0 ? null : (side ?? 'draw');
}

/** Null while undecided, and once elimination decides instead. */
export function evaluateCrippleVictory(
  state: IGameState,
): IObjectiveOutcome | null {
  const condition = state.crippleVictory;
  if (!condition) return null;

  const present = Object.values(unitsPresent(state));
  const isCrippled = (side: GameSide) => {
    const units = present.filter((u) => u.side === side);
    // Units on their way belong to the force and are fit.
    const waiting = Object.values(state.reinforcements ?? {}).filter(
      ({ unit }) => unit.side === side,
    ).length;
    const fit = units.filter(
      (u) =>
        getUnitOperability(u).onField &&
        (condition.crippledAtStart.includes(u.id) || !isUnitCrippled(u)),
    );
    return (
      (units.length - fit.length) * 100 >=
      condition.threshold * (units.length + waiting)
    );
  };
  const winningSide = lastSideHolding(state, isCrippled);
  if (winningSide === null) return null;

  return {
    decided: true,
    winningSide,
    reason: 'objective',
    objectiveType: 'cripple',
  };
}
