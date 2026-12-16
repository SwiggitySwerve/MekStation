/** Shared physical dimensions for the miniature, its plinth and its label.
 * @spec openspec/specs/unit-sprite-system/spec.md
 */
import type { IMechToken } from '@/types/gameplay';

import {
  miniatureScale,
  resolveMiniatureKit,
  resolveMiniatureProfile,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';
import { selectSprite } from '@/utils/sprites/spriteSelector';

import type { IMechModelInput } from './mechKit';

import { MechPosture } from './mechMesh';

export const BASE_RADIUS = 23;
export const MINIATURE_KEYLINE = 2.2;
const FIGURE_SCALE = 1.32;
const LIGHT_SCALE = miniatureScale('light', 'humanoid');

interface ITabletopMiniature extends IMechModelInput {
  readonly posture: MechPosture;
  readonly radius: number;
}

/** Visible units only. The model and the tag layout use the same kit and pose. */
export function tabletopMiniature(
  token: IMechToken,
  destroyed = token.isDestroyed,
): ITabletopMiniature {
  const { weight, archetype } = selectSprite(token);
  const profile = resolveMiniatureProfile({
    name: token.name,
    weight,
    archetype,
  });
  const kit = resolveMiniatureKit({ name: token.name });
  const posture = destroyed
    ? MechPosture.Wrecked
    : token.isProne
      ? MechPosture.Prone
      : MechPosture.Standing;
  // At board scale the scout's crest almost reaches the medium's helmet.
  // Leave a stronger size step without making assault models spill farther.
  const ratio =
    (miniatureScale(weight, archetype) / LIGHT_SCALE) *
    (weight === 'light' ? 0.82 : 1);
  return {
    profile,
    kit,
    archetype,
    posture,
    scale: FIGURE_SCALE * ratio,
    radius: BASE_RADIUS * Math.sqrt(ratio),
  };
}
