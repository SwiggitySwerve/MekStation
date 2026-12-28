/** Section losses of a sculpted body, checked on its real STL. */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { shellsOf } from '@/components/gameplay/miniatureHierarchy/meshShells';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { attachedGroups } from '../bodies/attach';
import { check } from '../bodies/measure';
import { fromIndexed, type IPart } from '../bodies/mesh';
import { TRIANGLE_TARGETS } from '../convert';
import { encodeMiniature } from '../encode';
import { converted } from './bodyConversion.test-support';
import {
  bodyCuts,
  describeDisplay,
  type IDisplayChecks,
} from './bodyDisplay.test-support';
import { describeBody } from './bodyFiles.test-support';

export interface IBodyLosses {
  readonly chassisId: string;
  readonly waist: number;
  readonly panes: readonly string[];
  /** Each simplified fitting must still enclose space with its faces out. */
  readonly solidFittings?: boolean;
  /** Some named parts are made of several solids. Count those separately. */
  readonly solidCount?: number;
  readonly display?: IDisplayChecks;
  /** Sections that the mech does not have. */
  readonly missing?: readonly SectionId[];
  /** The parts that leave with each section. */
  readonly losses: readonly (readonly [SectionId, RegExp])[];
}

/** Sculpted bipeds name each part by its place: these leave with the head,
 * a side torso or an upper arm. */
export const UPPER_LOSSES: IBodyLosses['losses'] = [
  [SectionId.HEAD, /^hd-/],
  [SectionId.LEFT_TORSO, /^l[ta]-/],
  [SectionId.RIGHT_TORSO, /^r[ta]-/],
  [SectionId.LEFT_UPPER_ARM, /^la-/],
  [SectionId.RIGHT_UPPER_ARM, /^ra-/],
];

/** A biped's leg losses. `shin` and `foot` are the part names, after the
 * leg's prefix, that leave with them. */
export const legLosses = (
  shin: string,
  foot: string,
): IBodyLosses['losses'] => [
  [SectionId.LEFT_THIGH, /^ll-/],
  [SectionId.RIGHT_THIGH, /^rl-/],
  [SectionId.LEFT_SHIN, RegExp('^ll-' + shin)],
  [SectionId.RIGHT_SHIN, RegExp('^rl-' + shin)],
  [SectionId.LEFT_FOOT, RegExp('^ll-' + foot)],
  [SectionId.RIGHT_FOOT, RegExp('^rl-' + foot)],
];

/** Triangle corners of every part that is in `surfaces`. */
function counts(
  surfaces: readonly IMiniatureSurface[],
  owners: ReadonlyMap<string, string>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { positions: p, indices } of surfaces)
    for (const i of indices) {
      const name = owners.get(p.subarray(3 * i, 3 * i + 3).join());
      if (!name) throw Error('Unexpected new corner ' + i);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  return counts;
}

/** A whole-section loss must remove exactly the named parts, without caps. */
export function expectWholeSections(
  { surfaces, owners }: Awaited<ReturnType<typeof converted>>,
  parts: readonly IPart[],
  cuts: readonly ISectionCut[],
  losses: IBodyLosses['losses'],
  checkContacts = true,
): void {
  const before = counts(surfaces, owners);
  const names = parts.map((p) => p.name);
  expect(names.filter((name) => !before.has(name))).toEqual([]);
  for (const [section, pattern] of losses) {
    expect(names.some((name) => pattern.test(name))).toBe(true);
    const result = segmentBodySurfaces(surfaces, [section], cuts);
    expect({ section, caps: result.capTriangles }).toEqual({
      section,
      caps: 0,
    });
    const after = counts(result.surfaces, owners);
    const wrong = names.filter(
      (name) =>
        (after.get(name) ?? 0) !== (pattern.test(name) ? 0 : before.get(name)),
    );
    expect({ section, wrong }).toEqual({ section, wrong: [] });
    if (checkContacts) {
      const remaining = attachedGroups(result.surfaces.flatMap(fromIndexed));
      expect({ section, groups: remaining.length }).toEqual({
        section,
        groups: 1,
      });
    }
  }
}

/** At both sizes the panes stay whole, and every section leaves in whole
 * parts: nothing of it stays, nothing else goes, and what stays is one piece. */
export function describeBodyLosses(
  name: string,
  {
    chassisId,
    waist,
    panes,
    solidFittings,
    solidCount,
    display,
    missing = [],
    losses,
  }: IBodyLosses,
): void {
  describeBody(name, (loaded) => {
    const { parts } = loaded;
    if (display) describeDisplay(loaded, chassisId, waist, missing, display);
    it.each(Object.values(TRIANGLE_TARGETS))(
      'keeps complete panes and removes whole named parts at target %i',
      async (target) => {
        const modelAtTarget = await converted(loaded, waist, target);
        const { surfaces, owners } = modelAtTarget;
        if (
          target === TRIANGLE_TARGETS.studio &&
          loaded.body.keepFaces.size &&
          loaded.raw.indices.length > target * 3
        ) {
          const ordinary = await converted(
            { ...loaded, body: { ...loaded.body, keepFaces: new Set() } },
            waist,
            target,
          );
          const identity = {
            id: chassisId,
            level: 'studio' as const,
            sourceHash: loaded.body.sha256,
            credit: name,
          };
          expect(
            encodeMiniature(surfaces, identity).equals(
              encodeMiniature(ordinary.surfaces, identity),
            ),
          ).toBe(true);
        }
        // Simplification can open a gap where the source solids intersect.
        const groups = attachedGroups(surfaces.flatMap(fromIndexed));
        expect(groups.map((g) => g.length)).toHaveLength(1);
        if (solidCount !== undefined)
          expect(groups[0]).toHaveLength(solidCount);
        if (solidFittings) {
          const flatOrInverted = groups[0].filter(({ mesh }) => {
            const { volume, open } = check(mesh);
            return open !== 0 || volume <= 1e-9;
          });
          expect(flatOrInverted).toHaveLength(0);
        }
        const eyes = surfaces.filter((s) => s.material === M.Eye);
        expect(new Set(shellsOf(eyes).shells.flat()).size).toBe(panes.length);
        expect([...counts(eyes, owners).keys()].sort()).toEqual(panes);
        const table = bodyCuts(surfaces, chassisId, missing);
        // The original solids are checked below. Recheck contacts after reduction.
        expectWholeSections(
          modelAtTarget,
          parts,
          table.sectionCuts,
          losses,
          loaded.raw.indices.length > 3 * target,
        );
      },
      30000,
    );

    it('leaves no part floating when a section is gone', () => {
      const loose = losses.filter(([, pattern]) => {
        const rest = parts.filter((p) => !pattern.test(p.name));
        return attachedGroups(rest.flatMap((p) => p.mesh)).length !== 1;
      });
      expect(loose.map(([section]) => section)).toEqual([]);
    }, 30000);
  });
}
