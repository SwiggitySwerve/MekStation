/**
 * The "Cripple enemy force" victory condition: a side loses once the chosen
 * share of its units is off the field or crippled (`isUnitCrippled`). Both
 * sides are judged alike, at the moments elimination is judged.
 */
import type { IGameConfig, IGameState, IUnitGameState } from '@/types/gameplay';
import type { IObjectiveOutcome } from '@/types/scenario/ScenarioInterfaces';

import { GameSide } from '@/types/gameplay';

import { isUnitCrippled } from '../crippledUnit';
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
): { readonly label: string; readonly detail: string } {
  const mission = state.mission && missionGoal(state, state.mission, viewer);
  const share = state.crippleVictory?.threshold;
  const custom = state.customVictory && customVictoryGoal(state.customVictory);
  const [label, detail] = mission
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
            : ['Destroy All', 'The last side with a unit on the field wins.'];
  if (turnLimit <= 0) return { label, detail };
  return {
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

/** Null while undecided, and once a side has no unit left: that is elimination. */
export function evaluateCrippleVictory(
  state: IGameState,
): IObjectiveOutcome | null {
  const condition = state.crippleVictory;
  if (!condition) return null;

  const force = (side: GameSide) => {
    const units = Object.values(state.units).filter((u) => u.side === side);
    const standing = units.filter((u) => getUnitOperability(u).onField);
    const fit = standing.filter(
      (u) => condition.crippledAtStart.includes(u.id) || !isUnitCrippled(u),
    );
    return {
      eliminated: standing.length === 0,
      crippled:
        (units.length - fit.length) * 100 >= condition.threshold * units.length,
    };
  };
  const player = force(GameSide.Player);
  const opponent = force(GameSide.Opponent);
  if (player.eliminated || opponent.eliminated) return null;
  if (!player.crippled && !opponent.crippled) return null;

  return {
    decided: true,
    winningSide:
      player.crippled && opponent.crippled
        ? 'draw'
        : opponent.crippled
          ? GameSide.Player
          : GameSide.Opponent,
    reason: 'objective',
    objectiveType: 'cripple',
  };
}
