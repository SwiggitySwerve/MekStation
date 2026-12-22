/**
 * Four independent ranged inserts on the CN11-OD torso. A short lens
 * beside the center seam and the adjacent launcher share the main backing.
 * Their actual mouths determine facing, even inside a broad torso casting.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  applyFrame,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from './launcherOutline';
import type { IMeasuredMouth } from './stockPieces';
import type { IStripMesh } from './stripMesh';

import {
  barrelAxis,
  barrelFaces,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { launcherOutline } from './launcherOutline';
import { printedShell } from './printedInsert';
import { makeSeat, distance } from './seats';
import { barrelShape, supported, type ICandidate } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import { attachedOnlyTo, shellWitness, span } from './stripShellGeometry';

/** Physical order shared by the roster check and the artist seat table. */
export const shieldInserts = [
  ['LEFT_TORSO', 'er-small-laser', true, 'laser.er.s1'],
  ['RIGHT_TORSO', 'mml-9', false, 'missile.mml.s2.r9'],
  ['CENTER_TORSO', 'er-medium-laser', false, 'laser.er.s2'],
  ['CENTER_TORSO', 'er-medium-laser', false, 'laser.er.s2'],
] as const;

interface ICasting {
  readonly lip: ILauncherOutline;
  readonly axes: readonly IBarrelAxis[];
}

interface IInsert {
  readonly seat: ReturnType<typeof makeSeat>;
  readonly shell: number;
  readonly reach: number;
  readonly frame: IBarrelAxis['frame'];
  readonly witness: ReturnType<typeof shellWitness>;
  readonly mouths?: readonly IMeasuredMouth[];
}

/** Decimation removes the central relief from one board laser. Its own
 * full-length shaft must still center on the studio axis at three depths. */
function confirmsShaft(mesh: IStripMesh, c: ICandidate, a: IBarrelAxis) {
  const faces = barrelFaces(mesh, c, 1);
  const [right, forward, up] = rotation(a.frame).map((v) => new Vector3(...v));
  const at = new Vector3(...a.frame.origin);
  return [0.4, 1, 2].every((d) => {
    const cut = section(
      faces,
      forward,
      forward.dot(at) - d * a.width,
      right,
      up,
    );
    return (
      cut &&
      Math.abs(cut.width - a.width) < 0.15 * a.width &&
      Math.abs(cut.height - a.height) < 0.15 * a.height &&
      Math.hypot(cut.x - right.dot(at), cut.z - up.dot(at)) < 0.1 * a.width
    );
  });
}

export function shieldWeapons(
  mesh: IStripMesh,
  height: number,
  high?: ICasting,
):
  | { readonly guns: readonly IInsert[]; readonly casting: ICasting }
  | undefined {
  const front: ICandidate[] = [],
    rear: ICandidate[] = [],
    plates: ICandidate[] = [];
  for (const s of mesh.shells) {
    const { lo, hi, id: shell } = s;
    if (
      Math.max(Math.abs(lo[0]), Math.abs(hi[0])) > height * 0.1 ||
      s.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      continue;
    const piece = { kind: 'shell' as const, lo, hi, shell };
    if (
      lo[0] > 0 &&
      span(s, 2) > 2 * span(s, 0) &&
      launcherPlate(mesh, piece, 1, height, 9)
    ) {
      const part = supported(mesh, piece, 1, height, true);
      if (part) plates.push(part);
    }
    if (!barrelShape(piece, height)) continue;
    const sign = hi[1] < 0 ? -1 : lo[1] > 0 ? 1 : 0;
    if (!sign || (sign < 0 && hi[0] >= 0)) continue;
    const part = supported(mesh, piece, sign, height);
    if (part?.support !== undefined && attachedOnlyTo(mesh, s, [part.support]))
      (sign > 0 ? front : rear).push(part);
  }
  if (front.length !== 2 || rear.length !== 1 || plates.length !== 1) return;
  const [plate] = plates;
  const lenses = [rear[0], ...front.sort((a, b) => b.center[0] - a.center[0])];
  if (
    plate.support === undefined ||
    lenses.some((c) => c.support !== plate.support)
  )
    return;
  const lip = high?.lip ?? launcherOutline(mesh, plate.shell, 1, 9);
  if (!lip?.wells || lip.wells.length !== 9) return;
  const print = printedShell(mesh, plate.shell, lip);
  if (!lip.wells.every(print.open)) return;
  const axes: IBarrelAxis[] = [];
  for (const [i, lens] of lenses.entries()) {
    const ref = high?.axes[i];
    const axis = barrelAxis(mesh, lens, i === 0 ? -1 : 1);
    if (!axis) {
      if (i !== 1 || !ref || !confirmsShaft(mesh, lens, ref)) return;
      axes.push(ref);
    } else {
      if (
        ref &&
        (distance(axis.frame.origin, ref.frame.origin) > 0.1 * ref.width ||
          distance(axis.frame.forward, ref.frame.forward) > 0.05)
      )
        return;
      axes.push(axis);
    }
  }
  const mouths = lip.wells.map(({ x, z, radius }) => ({
    origin: applyFrame(lip.frame, [x, 0, z]),
    direction: lip.frame.forward,
    radius,
  }));
  const candidates = [lenses[0], plate, lenses[1], lenses[2]];
  const frames = [axes[0].frame, lip.frame, axes[1].frame, axes[2].frame];
  const guns = candidates.map(({ center: at, shell, reach }, i) => {
    const frame = frames[i];
    const [location] = shieldInserts[i];
    const seat = makeSeat(
      {
        sample: {
          at,
          section: S[location],
          location: L[location],
          group: mesh.group,
          pixel: 0,
          incidence: 1,
        },
        forward: frame.forward,
        up: frame.up,
        scale: 1,
        score: 0,
      },
      i === 3 ? 'ct-front-2' : undefined,
    );
    return {
      seat,
      shell,
      reach,
      frame,
      witness: shellWitness(mesh.shells[shell]),
      ...(i === 1 ? { mouths } : {}),
    };
  });
  return { guns, casting: { lip, axes } };
}
