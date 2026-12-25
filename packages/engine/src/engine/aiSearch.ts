/**
 * Where a unit of the computer looks for the enemy while its side sees none:
 * first where the side last saw one, else along the straight line from its own
 * start hex to the opposite edge, else the ground the side has never looked at,
 * and at last the ground it has not looked at for the longest.
 *
 * The first two are MegaMek's (48fcb2f64, PathEnumerator.java case
 * MoveToContact, UnitBehavior.java:148): it heads for the places where it
 * noticed enemies, and with none for the opposite edge. The last one is ours:
 * without it the computer would stay at that edge for good.
 *
 * It knows no more than a player of its side: the places come from what the
 * side is told (`fogView/knowledge.ts`), the ground from where its own units
 * stood. The whole answer follows from the record, so a battle that is resumed
 * goes on in the same way.
 */
import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import {
  NO_KNOWLEDGE,
  type FogKnowledge,
} from '@/lib/battle-session/fogView/knowledge';
import { KnowledgeTrail } from '@/lib/battle-session/fogView/knowledgeTrail';
import { GameEventType } from '@/types/gameplay';
import { isOffMap } from '@/utils/gameplay/aerospace/flightStatus';
import {
  coordToKey,
  hexDistance,
  hexesInRange,
  hexLine,
} from '@/utils/gameplay/hexMath';
import {
  buildVisibilityState,
  hexesInSight,
} from '@/utils/gameplay/visibility';

/** How many turns a place where an enemy was seen is worth going to. */
const TRAIL_GOES_COLD = 6;
/**
 * Ground this near counts as looked at even with something in the way, so that
 * nobody waits for a view into a hex that cannot be had.
 */
const CLOSE_ENOUGH = 3;

interface ISearch {
  readonly trail: KnowledgeTrail;
  known: FogKnowledge;
  /** What was in sight from a hex, for each state the ground was in. */
  readonly views: Map<
    IGameState['terrainOverrides'],
    Map<string, readonly string[]>
  >;
}

/**
 * What was worked out for each battle, held as long as its opening. It grows
 * with the record, so a move costs only what is new since the last one.
 */
const searches = new WeakMap<IGameEvent, ISearch>();

/**
 * What a unit saw from where it stood in `state`, by the woods and walls of
 * that time. Worked out once for each place.
 */
function viewFrom(
  { trail, views }: ISearch,
  { config }: IGameSession,
  state: IGameState,
  unit: IUnitGameState,
): readonly string[] {
  const { terrainOverrides: terrain } = state;
  const places = views.get(terrain) ?? new Map<string, readonly string[]>();
  views.set(terrain, places);
  const stood = `${unit.id} ${coordToKey(unit.position)}`;
  const known = places.get(stood);
  if (known) return known;
  const board = buildVisibilityState(state, {
    grid: trail.boardIn(state),
    optionalRules: config.optionalRules,
  });
  const view = [
    ...hexesInRange(unit.position, CLOSE_ENOUGH),
    ...hexesInSight(unit, board),
  ].map(coordToKey);
  places.set(stood, view);
  return view;
}

/** The last turn in which the side looked at each hex; absent, never. */
function groundLookedAt(
  search: ISearch,
  session: IGameSession,
  side: GameSide,
): ReadonlyMap<string, number> {
  const looked = new Map<string, number>();
  const views = new Set<readonly string[]>();
  for (const state of [...search.trail.turns()].reverse()) {
    for (const unit of Object.values(state.units)) {
      if (unit.side !== side || unit.destroyed) continue;
      if (unit.hasRetreated || isOffMap(unit)) continue;
      const view = viewFrom(search, session, state, unit);
      if (views.has(view)) continue;
      views.add(view);
      for (const key of view) if (!looked.has(key)) looked.set(key, state.turn);
    }
  }
  return looked;
}

/**
 * Brings what the sides know up to date, and what `unit` sees before it moves.
 * Each move of the computer does it, so the first one that sees nobody does not
 * pay for all the turns before.
 * Undefined without hidden information, or without a record to go by.
 */
export function followBattle(
  session: IGameSession,
  unit: IUnitGameState,
): ISearch | undefined {
  const { config, events } = session;
  const [opening] = events;
  if (config.fogOfWar !== true) return undefined;
  if (opening?.type !== GameEventType.GameCreated) return undefined;
  const search = searches.get(opening) ?? {
    trail: new KnowledgeTrail(),
    known: NO_KNOWLEDGE,
    views: new Map(),
  };
  searches.set(opening, search);
  search.known = search.trail.after(events);
  const state = search.trail.turns().at(-1);
  if (state) viewFrom(search, session, state, unit);
  return search;
}

/** The hex to look at next, by what `followBattle` gave for this moment. */
export function hexToSearch(
  search: ISearch,
  session: IGameSession,
  grid: IHexGrid,
  side: GameSide,
  unit: IUnitGameState,
  spared: ReadonlySet<string>,
): IHexCoordinate | undefined {
  const away = (hex: IHexCoordinate) => hexDistance(unit.position, hex);

  const known = search.known[side] ?? {};
  const { turn: now } = session.currentState;
  const [mark] = Object.entries(known)
    .flatMap(([id, { seen, turn, lastKnown }]) =>
      seen || !lastKnown || lastKnown.destroyed || spared.has(id)
        ? []
        : [{ turn, at: lastKnown.position }],
    )
    .filter(({ turn }) => turn > now - TRAIL_GOES_COLD)
    .sort((a, b) => b.turn - a.turn || away(a.at) - away(b.at));
  if (mark) return mark.at;

  const looked = groundLookedAt(search, session, side);
  const start = search.trail.turns().find(({ units }) => units[unit.id])?.units[
    unit.id
  ]?.position;
  // Hex by hex, so that two sides that come across meet in the middle.
  const ahead =
    start &&
    hexLine(start, { q: 0 - start.q, r: 0 - start.r }).find((hex) => {
      const key = coordToKey(hex);
      return grid.hexes.has(key) && !looked.has(key);
    });
  if (ahead) return ahead;
  let best: { hex: IHexCoordinate; turn: number; away: number } | undefined;
  for (const [key, { coord: hex }] of grid.hexes) {
    const next = { hex, turn: looked.get(key) ?? -1, away: away(hex) };
    if (
      !best ||
      next.turn < best.turn ||
      (next.turn === best.turn && next.away < best.away)
    )
      best = next;
  }
  return best?.hex;
}
