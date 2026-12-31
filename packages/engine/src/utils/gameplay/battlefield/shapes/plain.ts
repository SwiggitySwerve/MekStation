/** The shape of a plain. */
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';

import { nearestTo, noiseField } from '../board';
import { type IBattlefieldDraft, between, grows, pick } from '../draft';
import {
  ACROSS_THE_FIELD,
  SIDE_TO_SIDE,
  addNoise,
  bearing,
  brokenRise,
  course,
  oval,
  patch,
} from './shapeTools';

/** A patch of about `share` of the board, round or oval, turned any way. */
function field(
  draft: IBattlefieldDraft,
  [u, v]: readonly [number, number],
  share: readonly [number, number],
  may: (i: number) => boolean = () => true,
): number[] {
  const { board, random } = draft;
  const count = Math.max(
    4,
    Math.round(board.count * between(random, share[0], share[1])),
  );
  const price = oval(
    board,
    [u, v],
    bearing(random),
    between(random, 1, 2.5),
    count,
  );
  const ragged = noiseField(board, random, 3);
  const from = nearestTo(board, u, v, may);
  return patch(board, from, count, (i) => price(i) + ragged[i]! * 0.4, may);
}

/** Any point of the board at most `reach` of the radius from its middle. */
const spot = (draft: IBattlefieldDraft, reach: number) => {
  const R = draft.board.radius * reach;
  return [
    between(draft.random, -R, R),
    between(draft.random, -R, R) * 0.8,
  ] as const;
};

/** A field of rough. */
function stones(draft: IBattlefieldDraft): void {
  for (const i of field(draft, spot(draft, 0.6), [0.04, 0.07]))
    draft.ground[i] = TerrainType.Rough;
}

/**
 * A shallow dry bed across the plain, a level under the ground it crosses but
 * not under the lowest level of the plain.
 */
function dryBed(draft: IBattlefieldDraft): void {
  const { random, height } = draft;
  const line = course(
    draft,
    pick(random, [...ACROSS_THE_FIELD, ...SIDE_TO_SIDE]),
    0.35,
  );
  const lowest = Math.round(Math.min(...height));
  for (const i of line) {
    draft.bed[i] = 1;
    height[i] = Math.max(lowest, Math.round(height[i]!) - 1);
  }
}

/** How often a plain where nothing grows has a rise for its grove. */
const BARE_RISE = 0.5;

/** A broken rise somewhere on the plain, off the start rows. */
function rise(draft: IBattlefieldDraft): void {
  brokenRise(draft, spot(draft, 0.4));
}

/**
 * Gives a dry plain something to fight over: a grove in the middle third of the
 * map, and one of a broken rise, a dry bed or a field of rough. Where nothing
 * grows, some plains have a broken rise for the grove and some stay open.
 */
function features(draft: IBattlefieldDraft): void {
  const { board, random } = draft;
  const R = board.radius;
  const band = Math.min(
    Math.floor(R / 3),
    startRowOf('player', hexagonOf(R)) - 1,
  );
  const at = [
    between(random, -0.95, 0.95) * R,
    between(random, -0.5, 0.5) * band,
  ] as const;
  const bare = !grows(draft.site) && random.next() < BARE_RISE;
  if (grows(draft.site)) {
    const inBand = (i: number) => Math.abs(board.r[i]!) <= band;
    for (const i of field(draft, at, [0.03, 0.055], inBand)) draft.grove.add(i);
  } else if (bare) brokenRise(draft, [at[0] * 0.6, at[1]]);
  // One rise is enough for a plain.
  pick(random, bare ? [stones, dryBed] : [rise, stones, dryBed])(draft);
}

/** Lays broad, shallow noise on the flat ground; a dry plain gets features. */
export function plain(draft: IBattlefieldDraft): void {
  addNoise(draft, 6, 0.5 + draft.site.relief);
  if (draft.site.water === 'none') features(draft);
}
