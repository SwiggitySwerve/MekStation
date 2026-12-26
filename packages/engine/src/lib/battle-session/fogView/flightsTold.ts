/**
 * The battle's own answer to what a side was told of the flights of others, so
 * that its fire is resolved from the hexes its players reckon with.
 */
import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { isAirborneGameUnit } from '@/utils/gameplay/groundToGround';

import { FogViewFold } from './fold';

interface IFollowed {
  readonly fold: FogViewFold;
  /** How many events were folded, and the last of them. */
  count: number;
  lastId?: string;
}

/** The view of each side of a battle, held as long as its opening. */
const followed = new WeakMap<IGameEvent, Map<GameSide, IFollowed>>();

/** The side's view of the whole record: the fold that also makes its frames. */
function viewOf(
  { id, events }: IGameSession,
  opening: IGameEvent,
  side: GameSide,
): FogViewFold {
  const sides = followed.get(opening) ?? new Map<GameSide, IFollowed>();
  followed.set(opening, sides);
  let view = sides.get(side);
  // A battle that was taken back starts afresh.
  if (!view || events[view.count - 1]?.id !== view.lastId) {
    view = { fold: new FogViewFold({ gameId: id, audience: side }), count: 0 };
    sides.set(side, view);
  }
  for (const event of events.slice(view.count)) view.fold.next(event);
  view.count = events.length;
  view.lastId = events.at(-1)?.id;
  return view.fold;
}

/**
 * The units as fire from the ground of `side` finds them: in a battle with
 * hidden information the aircraft of others have only the hexes of their
 * flight that the side saw. A session that is a side's view has no others.
 */
export function unitsWithFlightsTold(
  session: IGameSession,
  side: GameSide,
): Readonly<Record<string, IUnitGameState>> {
  const { config, currentState, events } = session;
  const { fogView, units } = currentState;
  const [opening] = events;
  if (config.fogOfWar !== true || fogView) return units;
  if (opening?.type !== GameEventType.GameCreated) return units;
  const flying = Object.values(units).filter(
    (unit) => unit.side !== side && isAirborneGameUnit(unit),
  );
  if (flying.length === 0) return units;
  const view = viewOf(session, opening, side);
  return {
    ...units,
    ...Object.fromEntries(
      flying.map((unit) => [unit.id, view.flightInSight(unit)]),
    ),
  };
}
