/**
 * Graded roads over a finished ground, with bridges and fords where they meet
 * water.
 */
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { OpenNodeHeap } from '@/utils/gameplay/movement/pathfinding';
import {
  ROAD_LEVEL_DIRT,
  ROAD_LEVEL_GRAVEL,
} from '@/utils/gameplay/movement/terrainRules';

import type { IBuiltFeature } from '../draft';

import { type ISettlementWork, Use, isWater, near, strip } from './site';

/** Road level of a paved road (MegaMek 48fcb2f64 Terrains.java:67-78). */
export const ROAD_LEVEL_PAVED = 1;

/** The level of a road: paved, dirt or gravel. */
export type RoadLevel =
  | typeof ROAD_LEVEL_PAVED
  | typeof ROAD_LEVEL_DIRT
  | typeof ROAD_LEVEL_GRAVEL;

/** The roads that lead out of a place. */
export interface ITrunkPlan {
  readonly road: RoadLevel;
  /** How many of the board's sides get a road, 5 at most. */
  readonly exits: number;
}

/** Construction factor of a bridge of a paved road, and of any other. */
const BRIDGE_CF = { paved: 100, plain: 40 } as const;

/** A search state is a hex and the direction it was entered in; 6 is none. */
const STATES = 7;
const NO_DIRECTION = 6;

/** What a bend on a water hex adds to the price of a road. */
const BEND_ON_WATER = 120;

const roadFeature = (level: RoadLevel): IBuiltFeature => ({
  type: TerrainType.Road,
  level,
});

const roadLevelAt = ({ draft }: ISettlementWork, i: number) =>
  draft.built.get(i)?.find(({ type }) => type === TerrainType.Road)?.level;

/**
 * The cheapest way for a road from a hex to the goal with the lowest sum of its
 * price and `goal(i)`, both ends included: gentle, straight, over short and
 * straight crossings and along old roads. `goal` is Infinity for a hex that is no goal, and a hex
 * with water is none. Empty when no goal can be reached. It never enters a
 * building, a tank, a kept hex or the crest of a ridge.
 */
export function route(
  work: ISettlementWork,
  from: number,
  goal: (i: number) => number,
  avoidBridge = 1,
  onRoad = 3,
): number[] {
  const { draft, use } = work;
  const { board, level, depth } = draft;
  // Water too deep for a ford, with neither ice nor a road's bridge over it.
  const wet = (i: number) =>
    depth[i]! > 0 &&
    !draft.ice[i] &&
    !draft.built.get(i)?.some(({ type }) => type === TerrainType.Bridge);
  const cost = new Float64Array(board.count * STATES).fill(Infinity);
  const prev = new Int32Array(board.count * STATES).fill(-1);
  const heap = new OpenNodeHeap<{ f: number; seq: number }>();
  // `seq` is the state itself, so of equal prices the lower state comes first.
  const start = from * STATES + NO_DIRECTION;
  cost[start] = 0;
  heap.push({ f: 0, seq: start });
  let end = -1;
  let endCost = Infinity;
  for (let node = heap.pop(); node && node.f < endCost; node = heap.pop()) {
    const { f, seq: state } = node;
    if (f > cost[state]!) continue;
    const i = Math.floor(state / STATES);
    const was = state % STATES;
    const g = goal(i);
    if (g < Infinity && !isWater(work, i) && f + g < endCost) {
      endCost = f + g;
      end = state;
    }
    for (let d = 0; d < 6; d++) {
      const j = board.beside[i * 6 + d]!;
      if (j < 0 || draft.ridge?.crest.has(j)) continue;
      const u = use[j];
      if (u === Use.Building || u === Use.Tank || u === Use.Kept) continue;
      const turn =
        was === NO_DIRECTION
          ? 0
          : Math.min((d - was + 6) % 6, (was - d + 6) % 6);
      if (turn === 3) continue;
      const old = u === Use.Road || u === Use.Bridge;
      const deep = !old && wet(j);
      const wasDeep = wet(i);
      let step = old ? onRoad : u === Use.Paved ? 16 : 10;
      step += turn === 0 ? 0 : turn === 1 ? 4 : 25;
      // Crossings are straight: a bend on a water hex is dear, fords, ice and
      // old roads included, so a road turns on the bank. It is a price, so the
      // road still bends in water where there is no other way.
      if (turn && isWater(work, i)) step += BEND_ON_WATER;
      if (!old) {
        const climb = Math.abs(level[j]! - level[i]!);
        step += climb === 0 ? 0 : climb === 1 ? 12 : climb === 2 ? 50 : 200;
        const ground = draft.ground[j];
        const trees = draft.woods[j]!;
        if (isWater(work, j) && !deep) step += 14;
        else if (deep) step += (depth[j]! > 1 ? 55 : 35) * avoidBridge;
        else if (
          trees === 2 ||
          (trees > 0 && draft.site.plants === 'jungle') ||
          ground === TerrainType.Swamp
        )
          step += 9;
        else if (trees > 0 || ground === TerrainType.Rough) step += 4;
        if (!deep && !wasDeep && near(work, j, (x) => isWater(work, x)))
          step += 5;
        if (board.onEdge[j]) step += 8;
        // Not side by side with another road; it joins that road instead.
        step +=
          6 *
          board.near[j]!.filter(
            (x) => x !== i && (use[x] === Use.Road || use[x] === Use.Paved),
          ).length;
      }
      const next = j * STATES + d;
      if (f + step < cost[next]!) {
        cost[next] = f + step;
        prev[next] = state;
        heap.push({ f: f + step, seq: next });
      }
    }
  }
  const path: number[] = [];
  for (let s = end; s >= 0; s = prev[s]!) path.push(Math.floor(s / STATES));
  return path.reverse();
}

const bridgeFeature = (constructionFactor: number): IBuiltFeature => ({
  type: TerrainType.Bridge,
  level: 1,
  constructionFactor,
});

/** Puts something on a hex in place of its trees and ground cover. */
function build(
  work: ISettlementWork,
  i: number,
  use: Use,
  built: readonly IBuiltFeature[],
): void {
  work.use[i] = use;
  strip(work, i);
  if (built.length > 0) work.draft.built.set(i, built);
}

/**
 * Makes one hex part of a road of this level. A dry hex gets the road. A dirt
 * or gravel track stays on the ice, and fords water of depth 1 or less that has
 * no deeper water beside it, as gravel at depth 0. All other water gets a
 * bridge and stays as it is. A paved road paves a track it runs along, and
 * brings the track's ford, ice or weaker bridge to a bridge of its own
 * strength, over the water as it then is. A hex paved as ground (`Use.Paved`)
 * is left, and so is a road by a road of the same or a lower kind.
 */
export function pave(work: ISettlementWork, i: number, level: RoadLevel): void {
  const { draft, use } = work;
  if (use[i] === Use.Paved) return;
  const paved = level === ROAD_LEVEL_PAVED;
  if (use[i] === Use.Bridge) {
    const strong = draft.built
      .get(i)
      ?.some((f) => f.constructionFactor === BRIDGE_CF.paved);
    if (paved && !strong)
      build(work, i, Use.Bridge, [bridgeFeature(BRIDGE_CF.paved)]);
    return;
  }
  if (use[i] === Use.Road) {
    if (paved && roadLevelAt(work, i) !== ROAD_LEVEL_PAVED)
      build(work, i, Use.Road, [roadFeature(level)]);
    return;
  }
  if (!isWater(work, i)) {
    build(work, i, Use.Road, [roadFeature(level)]);
    return;
  }
  const ice = draft.ice[i] === 1;
  if (ice && !paved) {
    build(work, i, Use.Bridge, []);
    return;
  }
  // A ford beside water of depth 2 would leave a step of 2 in the bottom.
  if (
    !ice &&
    !paved &&
    draft.depth[i]! <= 1 &&
    !near(work, i, (j) => draft.depth[j]! > 1)
  ) {
    draft.depth[i] = 0;
    draft.fords.add(i);
    build(work, i, Use.Bridge, [roadFeature(ROAD_LEVEL_GRAVEL)]);
    return;
  }
  build(work, i, Use.Bridge, [
    bridgeFeature(paved ? BRIDGE_CF.paved : BRIDGE_CF.plain),
  ]);
}

/** Paves a path and notes each of its steps for `grade`. */
export function layRoad(
  work: ISettlementWork,
  path: readonly number[],
  level: RoadLevel,
): void {
  path.forEach((i, k) => {
    pave(work, i, level);
    if (k) work.links.push([path[k - 1]!, i]);
  });
}

/**
 * Roads from the centre out of the place: to both sides' edges of the board,
 * then sideways, as many as `exits`. The first two have the plan's level, the
 * others that level when paved and else dirt. A road that cannot reach its side
 * is left out. Returns how many were laid.
 */
export function layTrunks(
  work: ISettlementWork,
  { road, exits }: ITrunkPlan,
): number {
  let laid = 0;
  const { random } = work;
  const { radius: R, q, r } = work.draft.board;
  const side = random.next() < 0.5 ? 1 : -1;
  const edges: ((i: number) => boolean)[] = [
    (i) => r[i] === R,
    (i) => r[i] === -R,
    (i) => q[i] === R * side || q[i]! + r[i]! === R * side,
    (i) => q[i] === -R * side || q[i]! + r[i]! === -R * side,
    (i) => q[i] === R * side || q[i]! + r[i]! === -R * side,
  ];
  edges.slice(0, exits).forEach((edge, k) => {
    // A small random price per hex of the edge says where the road leaves.
    const jitter = random.nextInt(1 << 30);
    const path = route(work, work.centre, (i) =>
      edge(i) ? ((i * 2654435761 + jitter) >>> 0) % 24 : Infinity,
    );
    layRoad(
      work,
      path,
      k < 2 || road === ROAD_LEVEL_PAVED ? road : ROAD_LEVEL_DIRT,
    );
    if (path.length > 0) laid++;
  });
  return laid;
}

/**
 * Lowers the higher hex of each link until no link climbs more than a level, in
 * 40 rounds at most. Where the higher hex has water, the lower one is raised to
 * a level below it instead. Two exceptions follow:
 *
 * - A step can stay: a dry hex between water and a much lower hex is raised for
 *   one link and cut for the other until the rounds run out.
 * - Of two linked water hexes the lower one moves.
 *
 * Nothing here checks the water; the caller has to run `waterFaults`
 * (`../water.ts`) afterwards.
 *
 * Known: cutting or raising a road hex can leave a new step of two or more
 * between it and a hex beside the road.
 */
export function grade(work: ISettlementWork): void {
  const { level } = work.draft;
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (const [x, y] of work.links) {
      const climb = level[x]! - level[y]!;
      if (Math.abs(climb) <= 1) continue;
      const high = climb > 0 ? x : y;
      const low = climb > 0 ? y : x;
      if (isWater(work, high)) level[low] = level[high]! - 1;
      else level[high] = level[low]! + 1;
      moved = true;
    }
    if (!moved) return;
  }
}
