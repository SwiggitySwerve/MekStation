/**
 * Loss cuts fitted offline to one released print: a closed box per lost
 * section, in place of the default cut of that section. A print without an
 * entry, or whose board mesh changed since the fit, keeps the default cuts.
 * `scripts/miniatures/fittedLossCuts.ts` writes the data.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { logger } from '@/utils/logger';

import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { IMiniatureAsset } from '../miniatureAssets/pack';

import { defaultBipedSectionCuts } from './bodySegmentation';
import committed from './data/fittedLossCuts.json';
import { SectionCutMode, type ISectionCut } from './hardpoints';
import {
  isSideTorso,
  omittedSectionsForLocations,
  type SectionId,
} from './sectionHierarchy';

/** Point, normal, then the low and high corner of the box, three numbers
 * each. `null` in a corner means no wall on that side. What lies on the
 * normal's side of the plane and inside the box is removed. */
export type FittedBox = readonly (number | null)[];

export interface IFittedLossEntry {
  /** `meshKey` of the board mesh the boxes were fitted to. */
  readonly mesh: string;
  /** One box per section id. */
  readonly cuts: Readonly<Record<string, FittedBox>>;
}

export type FittedMesh = Pick<IMiniatureAsset, 'id'> & {
  readonly board: Pick<IMiniatureAsset['board'], 'sha256'>;
};

/** The losses that can be fitted. */
export const FITTED_LOSSES = [
  'head',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
] as const;

/** The sections of one loss. It has a box for all of them or for none. The arm
 * that leaves with a side torso is cut by the boxes of its own loss. */
export function lossSections(
  loss: (typeof FITTED_LOSSES)[number],
): readonly SectionId[] {
  const sections = omittedSectionsForLocations([loss]);
  return sections.some(isSideTorso) ? sections.filter(isSideTorso) : sections;
}

const SECTIONS: ReadonlySet<string> = new Set(
  FITTED_LOSSES.flatMap(lossSections),
);

/** Whether a fit can hold a box for this section. */
export const isFittedSection = (section: string): boolean =>
  SECTIONS.has(section);

/** How far a side without a wall reaches. */
const NO_WALL = 1e6;
const MESH_KEY = /^[0-9a-f]{16}$/;
const AXES = [0, 1, 2] as const;

/** The name of a board mesh: the start of its hash in the manifest. */
export const meshKey = (sha256: string): string => sha256.slice(0, 16);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const corner = (box: FittedBox, from: number, open: number) =>
  AXES.map((k) => box[from + k] ?? open) as [number, number, number];

function boxErrors(box: unknown): string[] {
  if (!Array.isArray(box) || box.length !== 12) return ['needs 12 numbers'];
  const values = box as FittedBox;
  if (
    !values.slice(0, 6).every(Number.isFinite) ||
    !values.slice(6).every((v) => v === null || Number.isFinite(v))
  )
    return ['every number must be finite, or null for no wall'];
  const point = corner(values, 0, 0);
  const normal = corner(values, 3, 0);
  if (Math.abs(Math.hypot(...normal) - 1) > 1e-4)
    return ['the normal must be a unit vector'];
  const lo = corner(values, 6, -NO_WALL);
  const hi = corner(values, 9, NO_WALL);
  if (AXES.some((k) => lo[k] >= hi[k])) return ['empty box'];
  // The corner farthest along the normal must lie past the plane.
  const reach = AXES.reduce<number>(
    (sum, k) => sum + normal[k] * ((normal[k] > 0 ? hi[k] : lo[k]) - point[k]),
    0,
  );
  return reach > 0 ? [] : ['the box removes nothing'];
}

/** Why an entry cannot be used; empty when it can. */
export function fittedEntryErrors(entry: unknown): string[] {
  if (!isRecord(entry)) return ['an entry must be an object'];
  const errors: string[] = [];
  if (typeof entry.mesh !== 'string' || !MESH_KEY.test(entry.mesh))
    errors.push('mesh must be 16 hex digits');
  const cuts = entry.cuts;
  if (!isRecord(cuts) || Object.keys(cuts).length === 0)
    return [...errors, 'no cuts'];
  for (const [section, box] of Object.entries(cuts)) {
    if (!isFittedSection(section)) errors.push(`${section}: unknown section`);
    for (const error of boxErrors(box)) errors.push(`${section}: ${error}`);
  }
  for (const loss of FITTED_LOSSES) {
    const sections = lossSections(loss);
    const boxed = sections.filter((section) => Object.hasOwn(cuts, section));
    if (boxed.length > 0 && boxed.length < sections.length)
      errors.push(`${loss}: only a part of its sections has a box`);
  }
  return errors;
}

const boxCut = (base: ISectionCut, box: FittedBox): ISectionCut => ({
  ...base,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: corner(box, 0, 0), normal: corner(box, 3, 0) },
  bounds: { lo: corner(box, 6, -NO_WALL), hi: corner(box, 9, NO_WALL) },
  clipBounds: true,
});

/** The full cut list of a print with fitted boxes, or undefined when there is
 * none for this mesh. `surfaces` are the print's own. */
export function fittedLossCuts(
  asset: FittedMesh,
  surfaces: readonly IMiniatureSurface[],
  prints: Readonly<Record<string, unknown>> = committed,
): readonly ISectionCut[] | undefined {
  if (!Object.hasOwn(prints, asset.id)) return;
  const entry = prints[asset.id];
  const errors = fittedEntryErrors(entry);
  if (errors.length > 0) {
    logger.warn(`Ignored the fitted cuts of ${asset.id}: ${errors.join('; ')}`);
    return;
  }
  const { mesh, cuts } = entry as IFittedLossEntry;
  if (mesh !== meshKey(asset.board.sha256)) return;
  return defaultBipedSectionCuts(surfaces).map((cut) =>
    Object.hasOwn(cuts, cut.section) ? boxCut(cut, cuts[cut.section]) : cut,
  );
}
