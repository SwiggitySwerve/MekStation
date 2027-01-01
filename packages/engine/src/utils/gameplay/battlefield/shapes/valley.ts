/** The shape of a river valley. */
import { noiseField, spreadFrom } from '../board';
import { type IBattlefieldDraft, isFrozen, pick } from '../draft';
import { findRiver } from '../water';
import {
  ACROSS_THE_FIELD,
  SIDE_TO_SIDE,
  addNoise,
  course,
  steepParts,
} from './shapeTools';

/**
 * Lays out the course of the main river and its height: a flat floor along it,
 * then slopes on both sides. A frozen river takes the course of one on open
 * ground, which keeps off the start rows.
 */
export function valley(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const R = board.radius;
  if (isFrozen(site)) findRiver(draft);
  else
    draft.rivers.push(
      course(
        draft,
        pick(random, random.next() < 0.6 ? ACROSS_THE_FIELD : SIDE_TO_SIDE),
        0.32,
      ),
    );
  const line = draft.rivers[0]!;
  const { gap } = spreadFrom(board, line);
  const floor = noiseField(board, random, 6);
  const top = 2 + site.relief * 5;
  const spurs = noiseField(board, random, 5);
  for (let i = 0; i < board.count; i++) {
    const wide = (R <= 8 ? 1.8 : 2.8) + floor[i]! * 1.6;
    const slope = Math.max(0, gap[i]! - wide) * (R <= 8 ? 0.8 : 0.6);
    draft.height[i] = 1 + Math.min(top * (0.75 + 0.5 * spurs[i]!), slope);
  }
  addNoise(draft, 4, 0.55);
  steepParts(draft, 2, 0.3);
}
