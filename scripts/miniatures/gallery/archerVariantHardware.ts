/**
 * Local fittings on the Archer's existing stock mounts. Keep the original
 * heel, bore direction, cut planes and individual weapon ownership.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  type MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  sculptModule,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  applyFrame,
  IDENTITY_FRAME,
  invertFrame,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  podBounds,
  podPanels,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

type Hardware = ReturnType<typeof seatHardware>;

function localBounds(seat: ISeatHardpoint, mesh: readonly IMiniatureSurface[]) {
  return groupBounds(
    transformByFrame(mesh, invertFrame(seat.anchor.rest)),
    seat.group,
  );
}

/** The single medium laser replaces the two on the ARC-2R's rear plate.
 * Move one across half their separation without changing its scale or depth. */
export function singleRearLaser(
  seat: ISeatHardpoint,
  level: MountLevel,
): Hardware {
  const {
    supports,
    weapons: [a, b],
  } = seatHardware(seat, ['laser.s2', 'laser.s2'], level);
  const { rest } = seat.anchor;
  const delta = localBounds(seat, b).lo[0] - localBounds(seat, a).lo[0];
  const shift = new Vector3(...rotation(rest)[0]).multiplyScalar(
    (delta * rest.scale) / 2,
  );
  return {
    supports,
    weapons: [
      transformByFrame(a, { ...IDENTITY_FRAME, origin: shift.toArray() }),
    ],
  };
}

/** Use the taller dimension of the removed sleeve. Give the rack and
 * laser one uniform scale, reserving a tenth of the envelope for spacing.
 * Neither barrel may project past the original muzzle plane. */
export function stackedWrist(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  level: MountLevel,
): Hardware {
  const fit = seat.barrelFit!;
  const { rest } = seat.anchor;
  const parts = styles.map((style) => {
    const mesh = surfaces(
      sculpt(level, (f) => sculptModule(f, style)),
      seat.group,
    );
    const { lo, hi } = groupBounds(mesh, seat.group);
    return { mesh, style, lo, hi };
  });
  const height = parts.reduce((h, p) => h + p.hi[2] - p.lo[2], 0);
  const scale = Math.min(
    (0.9 * fit.width) / Math.max(...parts.map((p) => p.hi[0] - p.lo[0])),
    (0.9 * fit.height) / height,
    (fit.front - HEEL_INSET) / Math.max(...parts.map((p) => p.hi[1] - p.lo[1])),
  );
  const gap = (fit.height - height * scale) / 3;
  const slotFrames = parts.map(({ style, lo, hi }) => {
    const z =
      style === 'pulse.s2'
        ? -fit.height / 2 + gap - lo[2] * scale
        : fit.height / 2 - gap - hi[2] * scale;
    const origin = applyFrame(rest, [
      (-(lo[0] + hi[0]) * scale) / 2,
      HEEL_INSET - lo[1] * scale,
      z,
    ]);
    return { ...rest, origin, scale: rest.scale * scale };
  });
  const { supports } = seatHardware(seat, styles, level);
  return {
    supports,
    weapons: parts.map((p, i) => transformByFrame(p.mesh, slotFrames[i])),
    slotFrames,
  };
}

/** A pair of twenty-tube launchers replaces the tall sloping bank. Cut
 * two inserts from the measured outline, including its chamfers. Reserve
 * a seam of one tenth of the smallest printed well radius between them. */
export function splitBay(seat: ISeatHardpoint, level: MountLevel): Hardware {
  const pod = seat.podFace!;
  const { outline, wells } = pod.profile!;
  const { top, bottom } = podBounds(outline);
  const seam = Math.min(...wells!.map((w) => w.radius)) / 10;
  const weapons = [1, -1].map((sign, i) => {
    const bend = (bottom + top + sign * seam) / 2;
    const half = podPanels({ outline, ramp: { bend, grade: 0 } })[1 - i];
    const { width, height } = podBounds(half);
    const podFace = {
      width,
      height,
      front: pod.front,
      profile: { outline: half },
    };
    return seatHardware({ ...seat, podFace }, ['rocket.s3.r20'], level)
      .weapons[0];
  });
  return { supports: [], weapons };
}

/** Match the bearing plate below the bay to the width above it. Scale
 * around the measured armor contact to keep the plate seated. */
export function chestRockets(
  seat: ISeatHardpoint,
  bay: ISeatHardpoint,
  level: MountLevel,
): Hardware {
  const styles = ['rocket.s3.r20', 'rocket.s3.r20'] as const;
  const { lo, hi } = localBounds(
    seat,
    seatHardware(seat, styles, level).supports,
  );
  const { rest } = seat.anchor;
  const scale = (bay.podFace!.width * bay.anchor.rest.scale) / (hi[0] - lo[0]);
  const origin = applyFrame(rest, [
    0,
    HEEL_INSET * (1 - scale / rest.scale),
    0,
  ]);
  const frame = { ...rest, origin, scale };
  const hardware = seatHardware(
    { ...seat, anchor: { ...seat.anchor, rest: frame } },
    styles,
    level,
  );
  return { ...hardware, slotFrames: [frame, frame] };
}
