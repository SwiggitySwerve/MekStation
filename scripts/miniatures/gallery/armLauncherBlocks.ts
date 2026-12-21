/**
 * A Viking laser casting has three left sleeves and one right sleeve with
 * an insert. Only remove them when the original laser cores identify the
 * entire group and every sleeve is backed by the same arm block.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { GalleryTable } from './refine';
import type { IRemoval } from './types';

import { barrelFaces, firstHit } from './barrelAxis';
import { printedPart } from './printedInsert';
import { makeSeat, seatContact } from './seats';
import { stripMesh, StripEdits } from './stripMesh';
import { shellWitness } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

export interface ILauncherCarrier {
  readonly surfaceHash: string;
  readonly removals: readonly IRemoval[];
  readonly table: GalleryTable;
}

export interface IArmRack {
  readonly pair: boolean;
  readonly scale: number;
}

interface IArmBlocks {
  readonly body: readonly IMiniatureSurface[];
  readonly sleeves: readonly ReturnType<typeof shellWitness>[];
  readonly seats: readonly ISeatHardpoint[];
}

/** Trace each end of the stack back to the broad plane. The projecting
 * center rib by itself leaves the upper and lower heel edges unsupported. */
export function armLauncherBlocks(
  original: readonly IMiniatureSurface[],
  carrier: ILauncherCarrier,
  rack: IArmRack,
): IArmBlocks | undefined {
  const { removals, table } = carrier;
  const arms = table.hardpoints.filter((s) => isArmLocation(s.location));
  const left = arms
    .filter((s) => s.section === S.LEFT_UPPER_ARM)
    .sort((a, b) => seatContact(a)[2] - seatContact(b)[2]);
  const right = arms.find((s) => s.section === S.RIGHT_UPPER_ARM);
  const lasers = removals.filter((r) => isArmLocation(r.location));
  if (
    arms.length !== 4 ||
    left.length !== 3 ||
    !right ||
    arms.some(
      (s) =>
        s.group !== G.Upper ||
        s.facing !== HardpointFacing.FRONT ||
        !s.barrelFit ||
        s.barrelFit.estimated,
    ) ||
    removals.length !== 6 ||
    lasers.length !== 4 ||
    lasers.some((r) => !r.axis)
  )
    return;
  const mesh = stripMesh(original, G.Upper);
  const links = new ShellContacts(mesh);
  const edits = new StripEdits(mesh);
  const cores: number[] = [],
    sleeves: number[] = [];
  for (const r of removals) {
    const shell = printedPart(mesh, r);
    if (!shell) return;
    cores.push(shell.id);
  }
  const triangles = (ids: readonly number[]) =>
    ids.flatMap((id) => mesh.shells[id].triangles);
  if (
    !edits.remove(triangles(cores)) ||
    surfaceDigest(edits.apply(original)) !== carrier.surfaceHash
  )
    return;

  const half = new Vector3(...seatContact(left[2]))
    .sub(new Vector3(...seatContact(left[0])))
    .multiplyScalar(0.5);
  const scale = left[0].anchor.rest.scale * rack.scale;
  const seats: ISeatHardpoint[] = [];
  for (const seat of [left[1], right]) {
    const isLeft = seat === left[1];
    const local = cores.filter(
      (_, i) => removals[i].location === seat.location,
    );
    if (
      local.length !== (isLeft ? 3 : 1) ||
      local.some((id) => links.neighbors(id).length !== (isLeft ? 1 : 2))
    )
      return;
    const parts = local.flatMap((id) => links.neighbors(id));
    if (
      parts.length !== (isLeft ? 3 : 2) ||
      new Set(parts).size !== parts.length ||
      parts.some((id) =>
        mesh.shells[id].triangles.some(
          (t) => mesh.materialByTriangle[t] !== M.Frame,
        ),
      )
    )
      return;
    const block = new Set<number>();
    for (const part of parts) {
      const external = links
        .neighbors(part)
        .filter((id) => !parts.includes(id) && !local.includes(id));
      if (external.length !== 1) return;
      block.add(external[0]);
    }
    if (block.size !== 1) return;
    const [shell] = block;
    if (cores.includes(shell) || parts.includes(shell)) return;
    sleeves.push(...parts);
    const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
    const { forward } = seat.anchor.rest;
    const axis = new Vector3(...forward);
    const spacing = half.clone().addScaledVector(axis, -axis.dot(half));
    const up = spacing.clone().normalize().toArray();
    const center = new Vector3(...seatContact(seat));
    const depth = (offset: number) =>
      firstHit(
        new Ray(
          center.clone().addScaledVector(spacing, offset),
          axis.clone().negate(),
        ),
        faces,
      );
    const low = depth(-1),
      high = depth(1);
    const average = (low + high) / 2;
    if (
      !Number.isFinite(average) ||
      Math.abs(low - high) > scale * 0.01 ||
      !(depth(0) < average) ||
      !(spacing.length() > scale)
    )
      return;
    for (const offset of rack.pair ? [-1, 1] : [0]) {
      const at = center
        .clone()
        .addScaledVector(spacing, offset)
        .addScaledVector(axis, -average)
        .toArray();
      const suffix = offset === 0 ? 'center' : offset < 0 ? 'bottom' : 'top';
      seats.push(
        makeSeat(
          {
            forward,
            up,
            scale,
            score: 0,
            sample: { ...seat, at, pixel: 0, incidence: 1 },
          },
          (isLeft ? 'la' : 'ra') + '-root-' + suffix,
        ),
      );
    }
  }
  if (new Set(sleeves).size !== 5 || !edits.remove(triangles(sleeves))) return;
  return {
    body: edits.apply(original),
    sleeves: sleeves.map((id) => shellWitness(mesh.shells[id])),
    seats,
  };
}
