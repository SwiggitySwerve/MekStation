/** Shared shape of a detail request: a host face and ranked placements.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type {
  IMechPart,
  MechPartMaterial,
} from '../../../tabletop/mechKitParts';
import type { Face, IPlate } from './frame';

/** Half-step slabs and quarter-step trim. */
export const HALF = 0.5;
export const QUARTER = 0.25;

export type Level = 2 | 4;
export type Pair = readonly [number, number];

export interface IRequest {
  readonly level: Level;
  readonly host: string;
  readonly name: string;
  /** Rest on an earlier detail instead, still named for its anatomy host. */
  readonly on?: string;
  /** A fallback, skipped when the named detail was placed. */
  readonly unless?: string;
  /** Placements in preference order; the first clear one is kept. */
  readonly plates: readonly IPlate[];
  /** Mirrored partners share a key and are placed together or not at all. */
  readonly mirror?: string;
}

/** One request with placements tried in order as [centre, span] pairs. */
export function request(
  level: Level,
  host: string,
  name: string,
  face: Face,
  material: MechPartMaterial,
  tries: ReadonlyArray<readonly [at: Pair, span: Pair]>,
  extra: Pick<IRequest, 'on' | 'unless' | 'mirror'> = {},
): IRequest {
  const thickness = level === 2 ? HALF : QUARTER;
  return {
    level,
    host,
    name,
    ...extra,
    plates: tries.map(([at, span]) => ({
      name,
      face,
      at,
      span,
      material,
      thickness,
    })),
  };
}

export const outboard = (part: IMechPart): Face | null =>
  part.center[0] > 0.5 ? '+x' : part.center[0] < -0.5 ? '-x' : null;
