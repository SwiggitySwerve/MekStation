/** The shape of hill country. */
import { startRowOf } from '@/utils/gameplay/deployRows';

import { type IBattlefieldBoard, isGreat } from '../board';
import { type IBattlefieldDraft, between, clamp, grows, pick } from '../draft';
import { ACROSS_THE_FIELD, addHills, addNoise, steepParts } from './shapeTools';

/** Hills with a smaller share of trees than this are bare: it hides nothing. */
const BARE_VEGETATION = 0.02;

/**
 * Lays one or two broad ridges between the start rows, from one flank toward
 * the other, with a saddle to drive through. Some maps get none.
 */
function ridges(draft: IBattlefieldDraft): void {
  const { board, random, height } = draft;
  const R = board.halfWide;
  const row = startRowOf('player', board.size);
  if (random.next() < 0.15) return;
  const count = random.next() < 0.25 ? 2 : 1;
  for (let n = 0; n < count; n++) {
    const [du, dv] = pick(random, ACROSS_THE_FIELD);
    const u = between(random, -0.3, 0.3) * R * count;
    const v = between(random, -1.5, 1.5);
    const half = between(random, 0.55, 0.95) * R;
    const wide = Math.min(row, between(random, 3, 4.5));
    const top = between(random, 2.5, 4);
    const saddle = between(random, -0.5, 0.5) * half;
    for (let i = 0; i < board.count; i++) {
      const x = board.u[i]! - u;
      const y = board.v[i]! - v;
      const along = x * du + y * dv;
      const across = (y * du - x * dv) / wide;
      const end = (along / half) * (along / half);
      const crest =
        Math.max(0, 1 - across * across) * Math.max(0, 1 - end * end);
      const pass = 1 - 0.6 * Math.max(0, 1 - Math.abs(along - saddle) / 2.5);
      // Falls away before the start rows, so that nobody starts on the crest.
      const off = clamp((row - Math.abs(board.r[i]!)) / 2, 0, 1);
      height[i]! += top * crest * pass * off;
    }
  }
}

/** Hexes of a great board for each of its hills: 919 have 14. */
const HEXES_A_HILL = 65;

/** How many hills a board has, an even number, as they stand in pairs. */
const hillsOn = (board: IBattlefieldBoard): number =>
  isGreat(board)
    ? 2 * Math.round(board.count / HEXES_A_HILL / 2)
    : board.sizeClass <= 8
      ? 4
      : board.sizeClass <= 12
        ? 8
        : 14;

/**
 * Raises 4, 8 or 14 hills by the size of the board, and by its area on a great
 * one, in pairs on opposite sides
 * of the middle and adds noise. Dry hills where nothing to speak of grows get
 * ridges to cut the sight. Lets patches be two levels steep.
 */
export function hills(draft: IBattlefieldDraft): void {
  const { board, site } = draft;
  addHills(
    draft,
    hillsOn(board),
    2 + site.relief * 3.5,
    board.sizeClass <= 8 ? 3.5 : 4.5,
  );
  addNoise(draft, 5, 0.6);
  const dry = site.water === 'none' || site.water === 'dry_bed';
  if (dry && (!grows(site) || site.vegetation < BARE_VEGETATION)) ridges(draft);
  steepParts(draft, 2, 0.35);
}
