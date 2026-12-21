/**
 * A braced PPC and its recessed companion share one forearm casting.
 * Only the smaller socket needs extra clearance for some replacement guns.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray } from 'three';

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MIN_HOUSING_SCALE } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ICenterLens } from './centerLens';

import { BRACED_PPC_PAIR } from './armPairAxis';
import { barrelFaces, firstHit } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { completeRemoval, type IGalleryPrint } from './selection';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

function companion({ paired, strip }: IGalleryPrint['studio']) {
  const braces = paired.filter((r) => r.bracedPpc);
  const [ppc] = braces;
  if (
    strip.warnings.length ||
    braces.length !== 1 ||
    (ppc.location !== L.LEFT_ARM && ppc.location !== L.RIGHT_ARM) ||
    ppc.rear ||
    ppc.stockSocketOrder !== 1 ||
    !ppc.axis
  )
    return;
  const others = paired.filter((r) => r.location === ppc.location && r !== ppc);
  const [lens] = others;
  if (
    others.length !== 1 ||
    lens.kind !== 'shell' ||
    lens.rear ||
    lens.stockSocketOrder ||
    lens.capTriangles ||
    lens.stockPiece ||
    !lens.axis ||
    lens.axis.reach >= Math.min(lens.axis.width, lens.axis.height) / 4
  )
    return;
  return lens;
}

export function pairedArmLens(choice: IGalleryPrint): ICenterLens | undefined {
  const { geometry, score, studio, board, stock, stockId } = choice;
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    !completeRemoval(score)
  )
    return;
  const high = companion(studio);
  const low = high && companion(board);
  const axis = low && pairedBarrel(low, high);
  if (!axis) return;
  const { location } = high;
  // The braced gun takes the first socket. Require the same second
  // occupant on every stock variant before adjusting any other style.
  const guns = (row: (typeof stock)[number]) =>
    row.status.weapons
      .filter((w) => w.location === location && w.isRearMounted === false)
      .map((w) => w.style);
  const source = stock.find((row) => row.id === stockId);
  if (!source) return;
  const pair = guns(source);
  if (
    pair[0] !== 'ppc.light.s1' ||
    [...pair].sort().join('/') !== BRACED_PPC_PAIR ||
    stock.some((row) => {
      const arm = guns(row);
      return arm.length !== 2 || arm[1] !== pair[1];
    })
  )
    return;
  return {
    location,
    axis,
    board: board.strip.surfaces,
    reserved: new Set([pair[1]]),
  };
}

/** The board sleeve can flatten on one side. Trace each buried heel
 * vertex from the bore to that sleeve, at its own depth. Use one scale
 * for the affected styles on both meshes, keeping the axial fit intact. */
export function armHousingLimit(
  board: ICenterLens['board'],
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  front: number,
): number | undefined {
  const fit = seat.barrelFit;
  if (!fit || (seat.location !== L.LEFT_ARM && seat.location !== L.RIGHT_ARM))
    return;
  const frame = seat.anchor.rest;
  const inverse = invertFrame(frame);
  const mesh = stripMesh(transformByFrame(board, inverse), seat.group);
  const { shell } = frontFace(mesh, undefined, 0, 0, 1);
  if (shell === undefined) return;
  const walls = barrelFaces(mesh, { kind: 'shell', shell }, 1).filter(
    (face) => face.some((p) => p.y < HEEL_INSET) && face.some((p) => p.y > 0),
  );
  const lifted = { ...seat, barrelFit: { ...fit, rim: { front, styles } } };
  const ray = new Ray();
  let limit = 1;
  for (const style of styles) {
    const gun = seatHardware(lifted, [style], MountLevel.Board).weapons[0];
    for (const { positions: p } of transformByFrame(gun, inverse)) {
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i],
          y = p[i + 1],
          z = p[i + 2];
        const radius = Math.hypot(x, z);
        if (y >= HEEL_INSET - 1e-5 || radius < 1e-6) continue;
        ray.origin.set(0, y, 0);
        ray.direction.set(x, 0, z).normalize();
        const wall = firstHit(ray, walls);
        if (!Number.isFinite(wall)) return;
        limit = Math.min(limit, wall / radius);
      }
    }
  }
  if (limit < MIN_HOUSING_SCALE || limit >= 1) return;
  // Allow four Float32 rounding units at the outer edge of the housing.
  const radius = (Math.min(fit.width, fit.height) * frame.scale) / 2;
  const margin =
    (4 * 2 ** -23 * Math.max(radius, ...frame.origin.map(Math.abs))) / radius;
  return Math.max(MIN_HOUSING_SCALE, limit - margin);
}
