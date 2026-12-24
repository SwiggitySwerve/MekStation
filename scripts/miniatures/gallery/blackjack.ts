/** All nine kits share a chest ledge and shoulder bearings. The default
 * plane on the unarmed chests leaves half the side torso in place. On
 * narrower prints the automatic arm cut also takes the shoulder housing.
 * Keep both joints in place across the whole 45-ton family. */
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
/** Just outboard of the shoulder housing, inboard of the arm's own ball. */
const SHOULDER_PLANE = 10.06;
/**
 * The ledge between the centre chest block and each side torso, in order of
 * preference: a decimated mesh can leave an open seam at one position (BJ-5 at
 * the first), so the first that closes is used.
 */
const TORSO_PLANES = [3.16, 3.22] as const;

const ARMS: ReadonlySet<SectionId> = new Set([
  SectionId.LEFT_UPPER_ARM,
  SectionId.LEFT_FOREARM,
  SectionId.LEFT_HAND,
  SectionId.RIGHT_UPPER_ARM,
  SectionId.RIGHT_FOREARM,
  SectionId.RIGHT_HAND,
]);

export function pinBlackjackTorsos(
  chassisId: string,
  cuts: readonly ISectionCut[],
  closes: (cut: ISectionCut) => boolean = () => true,
): readonly ISectionCut[] {
  if (!chassisId.startsWith('blackjack-bj-')) return cuts;
  const pinned = new Set<SectionId>();
  return cuts.map((cut) => {
    const side =
      cut.section === SectionId.LEFT_TORSO
        ? -1
        : cut.section === SectionId.RIGHT_TORSO
          ? 1
          : 0;
    // The first cut of a side is its own plane; a later one is an extra plate.
    if (!side || pinned.has(cut.section)) return cut;
    pinned.add(cut.section);
    // BJ-5's side cut arrives with a waist floor the other prints do not have.
    const { section, group, mode, plane } = cut;
    const at = (x: number): ISectionCut => ({
      section,
      group,
      mode,
      plane: { ...plane, point: [side * x, 0, 0] },
    });
    return TORSO_PLANES.map(at).find(closes) ?? at(TORSO_PLANES[0]);
  });
}

export function pinBlackjackShoulders(
  chassisId: string,
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (!chassisId.startsWith('blackjack-bj-')) return cuts;
  return cuts.map((cut) => {
    if (!ARMS.has(cut.section)) return cut;
    const upper =
      cut.section === SectionId.LEFT_UPPER_ARM ||
      cut.section === SectionId.RIGHT_UPPER_ARM;
    const left = cut.section.startsWith('left-');
    const edge = left ? -SHOULDER_PLANE : SHOULDER_PLANE;
    const { bounds } = cut;
    return {
      ...cut,
      ...(upper
        ? {
            mode: SectionCutMode.REMOVE_SHELLS,
            plane: { ...cut.plane, point: [edge, 0, 0] as const },
          }
        : {}),
      ...(bounds
        ? {
            bounds: left
              ? { ...bounds, hi: [edge, bounds.hi[1], bounds.hi[2]] as const }
              : { ...bounds, lo: [edge, bounds.lo[1], bounds.lo[2]] as const },
          }
        : {}),
    };
  });
}
