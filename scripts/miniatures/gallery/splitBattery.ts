/**
 * A pair of parallel lasers may still share an arm casting at the cut
 * where the smaller row has already separated. Keep the first two collars
 * and move only the new cuts forward until both barrels stand alone.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { isTrimError } from '../mounts/trimTypes';
import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { steppedSupport, upperBore } from './splitBatteryAxes';
import { removeCandidate } from './strip';
import { profile } from './stripArmBore';
import {
  barrelShape,
  clearTrimBox,
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
  type ICandidate,
} from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';

function armSlice(
  mesh: IStripMesh,
  height: number,
  depth: number,
  sign: number,
) {
  const all = sliceHardware(
    mesh,
    depth,
    1,
    new Uint8Array(mesh.shells.length).fill(1),
  );
  const candidates: ICandidate[] = [];
  for (const p of all) {
    if ((sign * (p.lo[0] + p.hi[0])) / 2 <= height * 0.25) continue;
    if (p.protected || p.crossings < 6 || !clearTrimBox(p, all)) return;
    const c = supported(mesh, { ...p, kind: 'trim' }, 1, height, true);
    if (!c || candidates.some((g) => g.shell !== c.shell)) return;
    candidates.push(c);
  }
  return candidates.sort((a, b) => a.center[2] - b.center[2]);
}

interface IArm {
  readonly original: IStripMesh;
  readonly bare: IStripMesh;
  readonly strip: IStripResult;
  readonly high: boolean;
  readonly height: number;
  readonly upper: readonly IRemoval[];
  readonly collars: readonly ICandidate[];
  readonly pulse: ICandidate;
}

function inspect(
  original: IStripResult['surfaces'],
  strip: IStripResult,
  high: boolean,
  side: L,
): IArm | undefined {
  const upper = strip.removals
    .filter((r) => batteryArms.includes(r.location))
    .sort((a, b) => a.center[2] - b.center[2]);
  if (
    upper.length !== 2 ||
    upper.some(
      (r) =>
        r.location !== side ||
        r.rear ||
        r.kind !== 'trim' ||
        r.openings ||
        r.center[1] !== upper[0].center[1],
    )
  )
    return;
  const sign = side === L.RIGHT_ARM ? 1 : -1;
  const { height } = galleryBounds(original);
  const source = stripMesh(original, G.Upper);
  const bare = stripMesh(strip.surfaces, G.Upper);
  const roots = armSlice(source, height, upper[0].center[1], sign);
  if (roots?.length !== 3) return;
  const collars = roots.slice(1);
  if (
    collars.some((c, i) =>
      c.center.some((d, j) => Math.abs(d - upper[i].center[j]) > height * 1e-6),
    )
  )
    return;
  // The other gun sits on an isolated arm. Its full recessed muzzle and
  // separate outer housing distinguish this short sleeve from a joint.
  const lone = armSlice(bare, height, (height / 80) * 0.01, -sign);
  if (lone?.length !== 1) return;
  const [pulse] = lone;
  const shell = bare.shells[pulse.shell];
  const width = Math.max(pulse.width, pulse.height);
  if (
    Math.min(pulse.width, pulse.height) < width * 0.9 ||
    pulse.reach < 0.8 * width ||
    pulse.reach > width * 1.1 ||
    -sign * (sign > 0 ? shell.hi[0] : shell.lo[0]) < height * 0.25 ||
    shell.hi[1] !== pulse.hi[1] ||
    shell.hi[1] - shell.lo[1] < width * 2.5
  )
    return;
  return { original: source, bare, strip, high, height, upper, collars, pulse };
}

function recessed(
  mesh: IStripMesh,
  c: ICandidate,
  axis: IBarrelAxis,
  full: boolean,
) {
  const [x, , z] = axis.frame.origin;
  if (frontFace(mesh, undefined, x, z, 1).shell !== c.shell) return false;
  const { center, rim } = profile(mesh, c, axis);
  return (
    center > 0.05 &&
    center < 0.3 &&
    rim.filter((d) => d < center - 0.03).length >= (full ? 8 : 5)
  );
}

/** Both rows establish the roll. Infer no common aim from their bounding
 * boxes. The individual bore still supplies yaw, pitch, tip and depth. */
function oriented(roots: IRemoval[]) {
  const axes = roots.map((r) => r.axis ?? r.supportAxis);
  if (!axes.every((a) => !!a)) return;
  const tips = axes.map((a) => new Vector3(...a.frame.origin));
  const lower = tips[1].clone().sub(tips[0]);
  const upper = tips[3].clone().sub(tips[2]);
  const size = axes[0].width;
  if (
    axes.some(
      (a, i) =>
        Math.abs(a.width / size - (i < 2 ? 1 : 0.6)) > 0.05 ||
        Math.abs(a.height / a.width - 1) > 0.06 ||
        new Vector3(...a.frame.forward).distanceTo(
          new Vector3(...axes[0].frame.forward),
        ) > 0.025,
    ) ||
    lower.length() < size ||
    lower.length() > size * 1.5 ||
    upper.length() < size * 0.8 ||
    upper.length() > size * 1.3 ||
    tips[2].z - tips[1].z < size ||
    tips[2].z - tips[1].z > size * 1.5 ||
    tips[1].y - tips[2].y < size * 0.5 ||
    lower.normalize().distanceTo(upper.normalize()) > 0.06
  )
    return;
  const rowDirection = lower.add(upper).normalize();
  if (rowDirection.x < 0) rowDirection.negate();
  if (rowDirection.x < 0.9) return;
  return roots.map((r, i) => {
    const axis = axes[i];
    const up = rowDirection
      .clone()
      .cross(new Vector3(...axis.frame.forward))
      .normalize()
      .toArray();
    const adjusted = { ...axis, frame: { ...axis.frame, up } };
    return r.axis ? { ...r, axis: adjusted } : { ...r, supportAxis: adjusted };
  });
}

function complete(
  arm: IArm,
  depth: number,
  side: L,
  opposite: L,
  missing: string[],
): IStripResult | undefined {
  const { original, bare, strip, high, height, upper, collars, pulse } = arm;
  const sign = side === L.RIGHT_ARM ? 1 : -1;
  const sleeves = armSlice(original, height, depth, sign);
  if (sleeves?.length !== 4 || sleeves.some((c) => !barrelShape(c, height)))
    return;
  const lower = armSlice(bare, height, depth, sign);
  if (
    lower?.length !== 2 ||
    lower.some(
      (c, i) =>
        c.hi[1] !== sleeves[i].hi[1] ||
        c.center.some(
          (v, j) => Math.abs(v - sleeves[i].center[j]) > height * 1e-6,
        ),
    )
  )
    return;
  const small: IRemoval[] = [];
  for (const [i, collar] of collars.entries()) {
    const sleeve = sleeves[i + 2];
    if (collar.shell !== sleeve.shell || collar.hi[1] !== sleeve.hi[1]) return;
    const r = upper[i];
    const axis =
      r.axis ?? (high ? upperBore(original, collar, sleeve) : undefined);
    if (axis && recessed(original, collar, axis, true))
      small.push({ ...r, axis });
    else if (!high && !axis) {
      const supportAxis = steppedSupport(original, collar);
      if (!supportAxis) return;
      small.push({ ...r, supportAxis });
    } else return;
  }
  const edits = new StripEdits(bare);
  const cut: IRemoval[] = [];
  for (const c of [...lower, pulse]) {
    const single = c === pulse;
    const target = {
      location: single ? opposite : side,
      rear: false,
      openings: 0,
      count: single ? 1 : 4,
      mortar: false,
    };
    const r = removeCandidate(bare, edits, target, c, height);
    if (
      !r?.axis ||
      !r.capTriangles ||
      !recessed(bare, c, r.axis, high || single)
    )
      return;
    cut.push(r);
  }
  const bank = oriented([...cut.slice(0, 2), ...small]);
  if (!bank) return;
  return {
    surfaces: edits.apply(strip.surfaces),
    removals: [
      ...strip.removals.filter((r) => r.location !== side),
      ...bank,
      cut[2],
    ],
    warnings: strip.warnings.filter((w) => !missing.includes(w)),
  };
}

/** Keep all previous work on the torso. A failed arm measurement at
 * either resolution leaves the original pair of strips unchanged. */
export function pairedSplitBattery(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  stripped: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (
    status.issues ||
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    geometry.sections.includes(S.LEFT_HAND) ||
    geometry.sections.includes(S.RIGHT_HAND)
  )
    return;
  const guns = (side: L) => status.weapons.filter((m) => m.location === side);
  const [side, opposite] = [...batteryArms].sort(
    (a, b) => guns(b).length - guns(a).length,
  );
  const row = guns(side);
  const other = guns(opposite);
  if (
    row.length !== 4 ||
    other.length !== 1 ||
    other[0].style !== 'pulse.s2' ||
    other[0].isRearMounted !== false ||
    row.some(
      (m, i) =>
        m.isRearMounted !== false ||
        m.style !== (i < 2 ? 'laser.er.s2' : 'laser.er.s1'),
    )
  )
    return;
  const missing = [
    removalShortfall({ location: side, rear: false }, 2, 4),
    removalShortfall({ location: opposite, rear: false }, 0, 1),
  ];
  if (
    missing.some(
      (w) =>
        !stripped.high.warnings.includes(w) ||
        !stripped.low.warnings.includes(w),
    )
  )
    return;
  const a = inspect(studio, stripped.high, true, side);
  const b = a && inspect(board, stripped.low, false, side);
  if (!a || !b) return;
  // Refine the ordinary sweep by quarter steps for up to two intervals.
  for (let i = 1; i <= 8; i++) {
    const depth = a.upper[0].center[1] + (i * a.height) / 320;
    try {
      const high = complete(a, depth, side, opposite, missing);
      const low = high && complete(b, depth, side, opposite, missing);
      if (!high || !low) continue;
      const proof = confirmedArmStrips(
        high,
        low,
        side === L.LEFT_ARM ? [4, 1] : [1, 4],
      );
      if (proof) return proof;
    } catch (error) {
      if (!isTrimError(error)) throw error;
    }
  }
}
