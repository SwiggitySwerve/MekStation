/**
 * Reassign complete artist shells between existing motion groups without
 * changing their corners, winding, shading or paint.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { matchesFlankPatch } from './flankPatch';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';

type Body = readonly IMiniatureSurface[];

/** A weld can shift a shell centroid. Replay the actual selector and
 * preserve the original surviving destination surfaces in their original order.
 * A whole-shell cut preserves the order of surviving paints. */
export function sameSelection(
  body: Body,
  repaired: Body,
  moved: Body,
  cut: ISectionCut,
  removesDetail: boolean,
  extra?: ISectionCut,
): boolean {
  const select = (mesh: Body, cuts: readonly ISectionCut[]) =>
    segmentBodySurfaces(mesh, [cut.section], cuts).surfaces.filter(
      (s) => s.group === cut.group,
    );
  const old = select(body, [cut]),
    next = select(repaired, extra ? [cut, extra] : [cut]);
  return (
    next.length === old.length + (removesDetail ? 0 : moved.length) &&
    (removesDetail ||
      moved.every(
        (s, i) => s.indices.length === next[old.length + i].indices.length,
      )) &&
    surfaceDigest(old) === surfaceDigest(next.slice(0, old.length))
  );
}

/** The conversion splits the print on a horizontal plane. Ignore the
 * manufactured caps. Match the actual side walls on the two sides of
 * that plane, edge for edge with opposite winding, for every shell. */
export function matchesWaistRims(
  source: IStripMesh,
  ids: ReadonlySet<number>,
  destination: IStripMesh,
  waist: number,
  armPartners?: number,
  partner?: { readonly shell: number } | 'enclosing' | 'wing' | 'pinched',
): boolean {
  const wing = partner === 'wing';
  const pinched = partner === 'pinched';
  if (
    !ids.size ||
    (wing
      ? armPartners !== ids.size || source.group !== G.Lower
      : pinched
        ? armPartners !== undefined || source.group !== G.Upper
        : partner !== undefined && (armPartners !== 1 || ids.size !== 1)) ||
    source.group === destination.group ||
    [...ids].some((id) => source.shells[id]?.id !== id)
  )
    return false;
  const key = (p: Float32Array, i: number) =>
    pointKey(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
  // Arms travel up from the lower group. Hip caps travel down from above.
  const leg = source.group === G.Upper;
  const onSourceSide = (z: number) => (leg ? z > waist : z < waist);
  const rim = new Map<string, number>();
  const totals = new Map<number, number>();
  const matched = new Map<number, { lower: number; edges: number }>();
  const protrusions = new Set<string>();
  const { positions: p, indices: idx } = destination;
  for (let i = 0; i < idx.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = idx[i + j],
        b = idx[i + ((j + 1) % 3)],
        c = idx[i + ((j + 2) % 3)];
      if (onSourceSide(p[a * 3 + 2])) protrusions.add(key(p, a));
      if (
        p[a * 3 + 2] === waist &&
        p[b * 3 + 2] === waist &&
        (leg ? p[c * 3 + 2] < waist : p[c * 3 + 2] > waist)
      ) {
        const edge = key(p, b) + '|' + key(p, a);
        const owner = destination.shellByTriangle[i / 3];
        // A repeated edge cannot establish a unique attachment.
        rim.set(edge, rim.has(edge) ? -1 : owner);
        if (armPartners !== undefined)
          totals.set(owner, (totals.get(owner) ?? 0) + 1);
      }
    }
  }
  const { positions, indices } = source;
  for (const id of ids) {
    const shell = source.shells[id];
    let legOwner: number | undefined;
    if (
      (leg ? shell.lo : shell.hi)[2] !== waist ||
      !onSourceSide((leg ? shell.hi : shell.lo)[2])
    )
      return false;
    const starts = new Set<number>(),
      ends = new Set<number>();
    // A simplified wing can include a thin two-sided vane, and a hip rim
    // can touch itself at one corner. Both directed edges must have distinct
    // opposing partners, even at such a branch.
    const balance = wing || pinched ? new Map<number, number>() : undefined;
    for (const t of shell.triangles) {
      for (let j = 0; j < 3; j++) {
        const a = indices[t * 3 + j],
          b = indices[t * 3 + ((j + 1) % 3)],
          c = indices[t * 3 + ((j + 2) % 3)];
        if (
          onSourceSide(positions[a * 3 + 2]) &&
          protrusions.has(key(positions, a))
        )
          return false;
        if (
          positions[a * 3 + 2] !== waist ||
          positions[b * 3 + 2] !== waist ||
          !onSourceSide(positions[c * 3 + 2])
        )
          continue;
        const edge = key(positions, a) + '|' + key(positions, b);
        const owner = rim.get(edge);
        if (owner === undefined || (wing && a === b)) return false;
        if (balance) {
          rim.delete(edge);
          balance.set(a, (balance.get(a) ?? 0) + 1);
          balance.set(b, (balance.get(b) ?? 0) - 1);
        } else if (starts.has(a) || ends.has(b)) return false;
        if (leg) {
          // A single leg can carry a number of separate caps. A cap
          // spanning two lower shells cannot establish a unique leg.
          legOwner ??= owner;
          if (owner < 0 || owner !== legOwner) return false;
        }
        if (armPartners !== undefined) {
          if (owner < 0) return false;
          const upper = destination.shells[owner];
          // A recessed cuff plate can sit entirely inside a sleeve that
          // itself dips below the waist. Still require the entire opposing
          // rim, a single owner and no additional weld beneath the seam.
          if (partner === 'enclosing') {
            if (
              !shell.lo.every(
                (v, i) => v > upper.lo[i] && shell.hi[i] < upper.hi[i],
              )
            )
              return false;
          } else if (
            upper.lo[2] !== waist ||
            (typeof partner === 'object' && owner !== partner.shell)
          )
            return false;
          const pair = matched.get(owner) ?? { lower: id, edges: 0 };
          if (pair.lower !== id) return false;
          pair.edges++;
          matched.set(owner, pair);
        }
        starts.add(a);
        ends.add(b);
      }
    }
    if (balance && [...balance.values()].some((v) => v !== 0)) return false;
    const vane = wing && shell.triangles.length === 2;
    if (starts.size < (vane ? 2 : 3) || [...starts].some((v) => !ends.has(v)))
      return false;
  }
  // On an arm the entire rim of each upper patch must have a partner.
  // Counting the exact welds also rules out an extra vertex-only join.
  return (
    armPartners === undefined ||
    (matched.size === armPartners &&
      [...matched].every(([id, pair]) => pair.edges === totals.get(id)))
  );
}

export function moveShells(
  surfaces: readonly IMiniatureSurface[],
  fromGroup: G,
  shellIds: readonly number[],
  join?:
    | 'waist-rim'
    | 'flank-patch'
    | 'arm-rim'
    | 'leg-rim'
    | 'leg-rim-pinched'
    | 'mixed-arm'
    | 'sleeve-rim'
    | 'wing-rim',
):
  | {
      readonly surfaces: readonly IMiniatureSurface[];
      readonly original: readonly IMiniatureSurface[];
      readonly moved: readonly IMiniatureSurface[];
      readonly triangles: number;
    }
  | undefined {
  const ids = new Set(shellIds);
  if (!ids.size || ids.size !== shellIds.length) return;
  const source = stripMesh(surfaces, fromGroup);
  if (ids.size >= source.shells.length) return;
  const selected: number[] = [];
  for (const id of ids) {
    const shell = source.shells[id];
    if (!shell || shell.id !== id) return;
    for (const t of shell.triangles) selected.push(t);
  }
  const edits = new StripEdits(source);
  if (!edits.remove(selected)) return;
  const group = fromGroup === G.Lower ? G.Upper : G.Lower;
  const destination = stripMesh(surfaces, group);
  const existing = destination.shells.length;
  if (!existing) return;
  const original = edits.removed(surfaces);
  const moved = original.map((s) => ({ ...s, group }));
  const repaired = [...edits.apply(surfaces), ...moved];
  // The normal transfer forbids any weld. Only an arm can have one palm
  // meeting two complete upper patches at separate loops on the waist.
  const after = stripMesh(repaired, group).shells.length;
  if (join === 'flank-patch') {
    if (
      fromGroup !== G.Lower ||
      after !== existing ||
      !matchesFlankPatch(source, ids, destination)
    )
      return;
  } else if (join === 'mixed-arm') {
    // Some fingers are separate below an exactly split palm. Every
    // waist shell needs its own complete rim. Each remaining finger
    // must add a separate shell, ruling out an accidental vertex weld.
    const waist = groupBounds(surfaces, G.Lower).hi[2];
    const rims = new Set(
      shellIds.filter((id) => source.shells[id].hi[2] === waist),
    );
    const fingers = ids.size - rims.size;
    if (
      fromGroup !== G.Lower ||
      !fingers ||
      !rims.size ||
      after !== existing + fingers ||
      !matchesWaistRims(source, rims, destination, waist, rims.size)
    )
      return;
  } else if (join) {
    const arm = join === 'arm-rim';
    const sleeve = join === 'sleeve-rim';
    const wing = join === 'wing-rim';
    const pinched = join === 'leg-rim-pinched';
    const leg = join === 'leg-rim' || pinched;
    const pair = arm && ids.size === 1 && after === existing - 1;
    if (
      fromGroup !== (leg ? G.Upper : G.Lower) ||
      (!pair && after !== existing) ||
      !matchesWaistRims(
        source,
        ids,
        destination,
        groupBounds(surfaces, G.Lower).hi[2],
        arm || sleeve || wing ? ids.size + Number(pair) : undefined,
        sleeve ? 'enclosing' : wing ? 'wing' : pinched ? 'pinched' : undefined,
      )
    )
      return;
  } else if (after !== existing + ids.size) return;
  return { surfaces: repaired, original, moved, triangles: selected.length };
}
