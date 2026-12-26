/**
 * The armor of one section of a body alone, without the sections beyond it.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IChassisHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { meshTree } from '../mounts/checks';
import { trianglesOnlyIn } from './galleryGuns.test-support';
import { type Tree } from './meshRays.test-support';

export interface ISectionArmor {
  readonly mesh: readonly IMiniatureSurface[];
  readonly tree: Tree;
}

/** Finds the armor of a section: what its own cut takes away, less what the
 * cuts beyond it take. So a forearm does not count the hand, nor a torso the
 * arm. It throws for a section without any armor, which could hold no gun. */
export function sectionArmor(
  surfaces: readonly IMiniatureSurface[],
  table: Pick<IChassisHardpointTable, 'configuration' | 'sectionCuts'>,
): (section: S) => ISectionArmor {
  const without = (omitted: readonly S[]) =>
    segmentBodySurfaces(surfaces, omitted, table.sectionCuts).surfaces;
  const known = new Map<S, ISectionArmor>();
  return (section) => {
    const existing = known.get(section);
    if (existing) return existing;
    const whole = sectionSubtree(section, table.configuration);
    const rest = without(whole.filter((s) => s !== section));
    // No cut takes the center torso off, so it is all that stays above the
    // waist.
    const mesh =
      section === S.CENTER_TORSO
        ? rest.filter((s) => s.group === G.Upper)
        : trianglesOnlyIn(rest, without(whole));
    if (!mesh.length) throw Error(`The body has no armor for its ${section}`);
    const found = { mesh, tree: meshTree(mesh) };
    known.set(section, found);
    return found;
  };
}
