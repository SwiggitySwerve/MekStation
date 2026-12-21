/**
 * A side gun can sit on a separate plinth or share a casting with the
 * opposite missile drum. Both detail levels must confirm the same bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  parseStyle,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IProtrusion } from './stripCandidates';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError, type ITrimCut } from '../mounts/trimTypes';
import { pairedBarrel } from './barrels';
import { pairedHeadRotary } from './headRotary';
import { pairedBoardSocket } from './pods';
import {
  sleevedShoulderGun,
  weldedShoulderGun,
  type IShoulderCut,
} from './shoulderBore';
import { shoulderDrum } from './shoulderDrum';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryBounds, galleryEyes, StripEdits, stripMesh } from './stripMesh';
import { shellWitness } from './stripShellGeometry';

interface IShoulder {
  location: L;
  openings?: number;
}

const missing = (target: IShoulder) =>
  removalShortfall({ ...target, rear: false }, 0, 1);

function inspect(
  source: IStripResult,
  gun: IShoulder,
  style: ModuleStyle,
  drum?: IShoulder,
) {
  const { surfaces } = source;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper || eye.lo[0] >= 0 || eye.hi[0] <= 0)
    return;
  const { upper, height } = galleryBounds(surfaces);
  const reach = (upper.hi[0] - upper.lo[0]) * 0.28;
  const accepts =
    ({ location }: IShoulder) =>
    ({ lo, hi }: Pick<IProtrusion, 'lo' | 'hi'>) =>
      lo[2] > eye.hi[2] &&
      hi[1] > 0 &&
      Math.abs((lo[0] + hi[0]) / 2) < reach &&
      (location === L.LEFT_TORSO ? hi[0] < eye.lo[0] : lo[0] > eye.hi[0]);
  const mesh = stripMesh(surfaces, G.Upper);
  const bank = drum?.openings
    ? shoulderDrum(mesh, height, drum.openings, accepts(drum))
    : undefined;
  if (drum && !bank) return;
  const muzzle = (drum ? weldedShoulderGun : sleevedShoulderGun)(
    mesh,
    height,
    accepts(gun),
  );
  if (!muzzle || (bank && bank.part.shell !== muzzle.part.shell)) return;
  const edits = new StripEdits(mesh);
  function cut(target: IShoulder, fit: IShoulderCut): IRemoval | undefined {
    const {
      point,
      part: { lo, hi, ring, shell },
      inserts = [],
      reach,
      axis,
      face,
    } = fit;
    const pad = height * 0.0001;
    const move = (v: FrameVec3, d: number): FrameVec3 => [
      v[0] + d,
      v[1] + d,
      v[2] + d,
    ];
    try {
      const extra = inserts.flatMap((s) => s.triangles);
      const outline: ITrimCut = {
        shell,
        plane: { point, normal: [0, 1, 0] },
        box: { lo: move(lo, -pad), hi: move(hi, pad) },
      };
      const trim = trimProtrusion(mesh, outline);
      if (
        trim.caps.length !== 1 ||
        trim.caps[0].loops !== (face ? 2 : 1) ||
        trim.pieces.filter((p) => p.removed).length !== 1 ||
        !edits.trim({ ...trim, removed: [...trim.removed, ...extra] })
      )
        return;
      return {
        ...target,
        kind: 'trim',
        rear: false,
        center: point,
        width: ring.hi[0] - ring.lo[0],
        height: ring.hi[2] - ring.lo[2],
        reach,
        ...(axis ? { axis } : {}),
        ...(face ? { face } : {}),
        ...(inserts.length && axis
          ? {
              stockPiece: {
                style,
                cut: outline,
                shroud: {
                  carrier: shellWitness(mesh.shells[shell]),
                  inserts: inserts.map(shellWitness),
                },
              },
            }
          : {}),
        removedTriangles:
          trim.removed.length + trim.clipped.length + extra.length,
        capTriangles: trim.capTriangles,
      };
    } catch (e) {
      if (!isTrimError(e)) throw e;
    }
  }
  const bore = cut(gun, muzzle);
  if (!bore) return;
  const rack = drum && bank ? cut(drum, bank) : undefined;
  if (drum && !rack) return;
  const added = rack ? [bore, rack] : [bore];
  const body = edits.apply(surfaces);
  const after = stripMesh(body, G.Upper);
  for (const {
    center: [x, y, z],
  } of added) {
    if (
      Math.abs(frontFace(after, undefined, x, z, 1).depth - y) >
      height * 0.0001
    )
      return;
  }
  const strip = {
    surfaces: body,
    removals: [...source.removals, ...added],
    warnings: source.warnings.filter(
      (w) => !added.some((r) => w === missing(r)),
    ),
  };
  return { strip, bore, rack };
}

export function pairedShoulderWeapons(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  const sides = status.weapons.filter(
    (w) => w.location === L.LEFT_TORSO || w.location === L.RIGHT_TORSO,
  );
  const guns = sides.filter((w) =>
    ['laser', 'autocannon'].includes(parseStyle(w.style).family),
  );
  if (
    guns.length !== 1 ||
    sides.length > 2 ||
    sides.some((w) => w.isRearMounted !== false)
  )
    return;
  const gun = { location: guns[0].location! };
  const other = sides.find((w) => w !== guns[0]);
  if (
    other &&
    (!isLauncherStyle(other.style) || other.location === gun.location)
  )
    return;
  const drum = other
    ? { location: other.location!, openings: launcherOpenings(other.style) }
    : undefined;
  const targets = drum ? [gun, drum] : [gun];
  if (
    [high, low].some(
      (s) =>
        targets.some(
          (t) =>
            !s.warnings.includes(missing(t)) ||
            s.removals.some((r) => r.location === t.location),
        ) ||
        ![L.LEFT_ARM, L.RIGHT_ARM].every((arm) =>
          s.removals.some((r) => r.location === arm && !r.rear),
        ),
    )
  )
    return;
  const a = inspect(high, gun, guns[0].style, drum);
  const b = a && inspect(low, gun, guns[0].style, drum);
  if (!a || !b || !pairedBarrel(b.bore, a.bore)) return;
  if (
    drum &&
    (!a.rack ||
      !b.rack ||
      pairedBoardSocket(b.rack, a.rack).face !== a.rack.face)
  )
    return;
  return (
    pairedHeadRotary(a.strip, b.strip, status) ?? {
      high: a.strip,
      low: b.strip,
    }
  );
}
