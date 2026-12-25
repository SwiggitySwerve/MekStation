/** The units a launch adds to the chosen forces: reinforcements and trucks. */
import type {
  IQuickGameForce,
  IQuickGameInstance,
  IQuickGameUnit,
} from '@/types/quickgame';

import { withConvoyTrucks } from './quickGameConvoyTrucks';
import { quickGameOpponentForce } from './quickGameOpponent';

/** Whether the player chose this unit, rather than a launch adding it. */
export function isChosenUnit(unit: IQuickGameUnit): boolean {
  return !unit.isConvoy && unit.arrivesOnTurn === undefined;
}

/** The units a scenario's reinforcement modifiers bring to one side. */
export function quickGameReinforcements(
  scenario: IQuickGameInstance['scenario'],
  side: 'player' | 'opponent',
): readonly IQuickGameUnit[] {
  return (scenario?.reinforcements ?? [])
    .filter((each) => each.side === side)
    .flatMap(({ turn, force }) =>
      quickGameOpponentForce(force).units.map((unit, index) => ({
        ...unit,
        instanceId: `reinforcement-${side}-${index + 1}`,
        arrivesOnTurn: turn,
      })),
    );
}

/**
 * The game as it is fought: with a convoy's trucks and the reinforcements. The
 * totals stay those of the chosen force. Units of an earlier launch are
 * replaced.
 */
export function asFought<T extends IQuickGameInstance>(game: T): T {
  const withArrivals = <F extends IQuickGameForce | null>(
    force: F,
    side: 'player' | 'opponent',
  ): F =>
    force && {
      ...force,
      units: [
        ...force.units.filter(isChosenUnit),
        ...quickGameReinforcements(game.scenario, side),
      ],
    };
  return withConvoyTrucks({
    ...game,
    playerForce: withArrivals(game.playerForce, 'player'),
    opponentForce: withArrivals(game.opponentForce, 'opponent'),
  });
}
