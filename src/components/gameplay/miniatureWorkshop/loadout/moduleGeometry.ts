import type { IMountStyle, MiniatureFamily, VoxelDetail } from './types';

/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy } from '../voxelStudies/blocks';
import { array } from './shapes/arrays';
import { flamer, laser, ppc, pulse } from './shapes/energy';
import {
  artillery,
  autocannon,
  gauss,
  machineGun,
  rotary,
} from './shapes/frames';
import { collar, type Shape } from './shapes/relief';
import {
  ammo,
  electronics,
  heatSink,
  jump,
  melee,
  sensor,
  shield,
  structure,
  utility,
} from './shapes/systems';

const shapes: Record<MiniatureFamily, Shape> = {
  ppc,
  laser,
  pulse,
  flamer,
  gauss,
  autocannon,
  rotary,
  'machine-gun': machineGun,
  artillery,
  missile: array,
  streak: array,
  rocket: array,
  melee,
  shield,
  sensor,
  electronics,
  jump,
  'heat-sink': heatSink,
  ammo,
  structure,
  utility,
};

/** The attachment plane is Y=0. Placement and highlighting belong to the caller. */
export function moduleGeometry(
  style: IMountStyle,
  detail: VoxelDetail,
): readonly IMechPart[] {
  const { upper, parts } = voxelStudy();
  upper.box('join', MechPartMaterial.Frame, [-1, 0, -1], [1, 1, 1]);
  collar(upper, style.variant);
  // Only positive whole catalog designations have a numbered visual.
  const { rating } = style;
  const validRating =
    rating === undefined || (Number.isSafeInteger(rating) && rating > 0);
  shapes[style.family](
    upper,
    validRating ? style : { ...style, rating: undefined },
    detail,
  );
  return parts;
}
