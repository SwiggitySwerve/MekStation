/**
 * Joins a body and its weapons into one model, each weapon on its connection
 * point. A lost section is cut from the body with the body's own cuts, and
 * its weapons go with it.
 * @spec docs/miniature-weapon-mounts.md
 */
import { isLegLocation } from '@/types/construction/mechConfigHelpers';

import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IWeaponFit } from './fitWeapons';

import { partsFromSurfaces } from '../miniatureAssets/decode';
import { merge } from '../miniatureAssets/surfaces';
import { segmentBodySurfaces } from '../miniatureHierarchy/bodySegmentation';
import { applyFrameToAll } from '../miniatureHierarchy/frames';
import {
  effectiveSection,
  type SectionId,
} from '../miniatureHierarchy/sectionHierarchy';
import { unarmedBodyCuts } from '../miniatureHierarchy/unarmedBodyCuts';
import { MechPartGroup } from '../tabletop/mechKitParts';

/** The surfaces of each loaded weapon, by shape id. */
export type ShapeSurfaces = ReadonlyMap<string, readonly IMiniatureSurface[]>;

export interface IFittedAssembly {
  readonly assetId: string;
  readonly bodySurfaces: readonly IMiniatureSurface[];
  readonly fit: IWeaponFit;
  readonly shapes: ShapeSurfaces;
  readonly omittedSections?: readonly SectionId[];
}

export function assembleFitted({
  assetId,
  bodySurfaces,
  fit,
  shapes,
  omittedSections = [],
}: IFittedAssembly): readonly IAuthoredPart[] {
  const body = segmentBodySurfaces(
    bodySurfaces,
    omittedSections,
    unarmedBodyCuts(assetId),
    { repair: true },
  ).surfaces;
  const turns = bodySurfaces.some((s) => s.group === MechPartGroup.Upper);
  const weapons = fit.weapons.flatMap(({ seat, shape, frame }) => {
    const section = effectiveSection(undefined, seat.location);
    if (section && omittedSections.includes(section)) return [];
    const surfaces = shapes.get(shape.id);
    if (!surfaces) throw Error('Weapon not loaded: ' + shape.id);
    const group =
      turns && !isLegLocation(seat.location)
        ? MechPartGroup.Upper
        : MechPartGroup.Lower;
    return surfaces.map((s) => ({
      ...s,
      group,
      positions: applyFrameToAll(frame, s.positions, 'points'),
      normals: applyFrameToAll(frame, s.normals, 'directions'),
    }));
  });
  return partsFromSurfaces(assetId, merge([...body, ...weapons]));
}
