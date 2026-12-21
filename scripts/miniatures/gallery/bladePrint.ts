/**
 * Two removable, sealed forearm shafts and a separately blanked four-port
 * tower. This unlabelled sword pose cannot establish a stock LRM-20 match.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { IBarrelAxis } from './barrelAxis';
import type { IBladeTower } from './bladeSleeve';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IStripResult } from './types';

import { barrelAxesAgree } from './barrels';
import { bladeSleeve, bladeTower, extendedSleeve } from './bladeSleeve';
import { trimBladeEmitter } from './bladeTrim';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryBounds, galleryEyes, StripEdits, stripMesh } from './stripMesh';
import { plates, wellGraph, wellsOnPlane } from './stripWells';
import { closePlate } from './stripWellsPatch';

export function bladeLoadout(stock: readonly IMiniatureMount[]): boolean {
  const weapons = stock.flatMap((m) => {
    const style = weaponModuleStyle(m);
    return style ? [{ ...m, style }] : [];
  });
  const has = (location: L, style: string) =>
    weapons.some((m) => m.location === location && m.style === style);
  return (
    weapons.length === 4 &&
    weapons.every((m) => m.isRearMounted === false) &&
    has(L.RIGHT_ARM, 'gauss.s2') &&
    has(L.LEFT_ARM, 'pulse.s1') &&
    has(L.LEFT_TORSO, 'missile.lrm.s3.r20') &&
    has(L.LEFT_TORSO, 'machine-gun.ams.s1')
  );
}

interface IBladePose {
  readonly mesh: IStripMesh;
  readonly eye: ReturnType<typeof galleryEyes>['eye'];
  readonly tower: IBladeTower;
  readonly sleeve: IBarrelAxis;
  readonly other?: IBarrelAxis;
  readonly height: number;
  readonly upper: ReturnType<typeof galleryBounds>['upper'];
}

export function bladePose(
  body: IStripResult['surfaces'],
): IBladePose | undefined {
  const { upper, lower, height } = galleryBounds(body);
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (
    !eye.has ||
    headGroup !== G.Upper ||
    upper.hi[1] < height / 2 ||
    upper.hi[0] < height / 2 ||
    upper.lo[0] > -height * 0.7 ||
    upper.lo[2] >= lower.hi[2]
  )
    return;
  const mesh = stripMesh(body, G.Upper);
  if (mesh.shells.length !== 1) return;
  const sleeve = bladeSleeve(mesh, height);
  const tower = sleeve && bladeTower(mesh, eye, height);
  if (!sleeve || !tower) return;
  return {
    mesh,
    eye,
    tower,
    sleeve,
    other: extendedSleeve(mesh, height),
    height,
    upper,
  };
}

function blankTower(
  { mesh, tower, height, upper }: IBladePose,
  body: IStripResult['surfaces'],
) {
  const graph = wellGraph(mesh);
  const { rim, at, width } = tower;
  // Limit the pocket walk by the span of this outstretched casting.
  // The measured back of the cavity independently limits every floor.
  const span = Math.max(height, upper.hi[0] - upper.lo[0]);
  const panels = plates(graph, 1, height).filter(
    (p) => p.normal.y > 0.999 && Math.abs(p.d - at[1]) < width * 0.001,
  );
  if (panels.length !== 1) return;
  const [plane] = panels;
  const wells = wellsOnPlane(graph, plane, span, 4)?.sort(
    (a, b) => a.mouth.z - b.mouth.z,
  );
  if (
    !wells ||
    wells.some(
      (w) =>
        Math.abs(at[1] - w.depth - rim.lo[1]) > width * 0.01 ||
        Math.abs(w.mouth.x - at[0]) > width * 0.04,
    )
  )
    return;
  const bounds = new Box3().setFromPoints(
    wells.flatMap((w) => w.rim.map((i) => graph.points[i])),
  );
  if (
    bounds.min.x <= rim.lo[0] ||
    bounds.max.x >= rim.hi[0] ||
    bounds.min.z <= rim.lo[2] ||
    bounds.max.z >= rim.hi[2]
  )
    return;
  const patch = closePlate(graph, plane, wells, bounds, 1);
  const edits = new StripEdits(mesh);
  if (!patch || !edits.closeWells(patch.removed, patch.patch, patch.support))
    return;
  const surfaces = edits.apply(body);
  const blank = stripMesh(surfaces, G.Upper);
  if (
    blank.shells.length !== 1 ||
    wells.some(
      ({ mouth }) =>
        Math.abs(
          frontFace(blank, undefined, mouth.x, mouth.z, 1).depth - mouth.y,
        ) >
        width * 0.001,
    )
  )
    return;
  return { surfaces, wells };
}

const armWarnings = [L.LEFT_ARM, L.RIGHT_ARM].map((location) =>
  removalShortfall({ location, rear: false }, 0, 1),
);

function inspect(strip: IStripResult) {
  if (
    strip.removals.length ||
    !armWarnings.every((w) => strip.warnings.includes(w))
  )
    return;
  const pose = bladePose(strip.surfaces);
  if (!pose?.other) return;
  const blank = blankTower(pose, strip.surfaces);
  if (!blank) return;
  const left = trimBladeEmitter(blank.surfaces, pose.other, L.LEFT_ARM);
  const right = left && trimBladeEmitter(left.body, pose.sleeve, L.RIGHT_ARM);
  if (!left || !right) return;
  const result: IStripResult = {
    surfaces: right.body,
    removals: [left.removal, right.removal],
    // The four closed wells locate a blank covering panel. An LRM-20
    // and a separate AMS are both still unresolved on the source print.
    warnings: strip.warnings.filter((w) => !armWarnings.includes(w)),
  };
  return { result, wells: blank.wells, tower: pose.tower };
}

export function pairedBladePrint(
  base: IArmStrips,
  geometry: IGalleryGeometry,
  stock: readonly IMiniatureMount[],
): IArmStrips | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !bladeLoadout(stock)
  )
    return;
  const high = inspect(base.high);
  const low = high && inspect(base.low);
  if (!high || !low) return;
  const limit = 0.04 * high.tower.width;
  if (
    high.wells.some(
      (w, i) =>
        w.mouth.distanceTo(low.wells[i].mouth) > limit ||
        Math.abs(w.depth - low.wells[i].depth) > limit,
    ) ||
    high.result.removals.some((r, i) => {
      const other = low.result.removals[i];
      return (
        !r.supportAxis ||
        !other.supportAxis ||
        r.location !== other.location ||
        !barrelAxesAgree(r.supportAxis, other.supportAxis)
      );
    })
  )
    return;
  return { high: high.result, low: low.result };
}
