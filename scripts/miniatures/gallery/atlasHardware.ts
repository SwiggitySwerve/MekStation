/**
 * Offline stock proposals for four variants on the unlabelled atlas-r3.
 * Use the opposite plug as a size reference, retaining each existing plate,
 * firing axis, heel depth and damage owner. No additional source cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointFacing,
  isPrimarySeat,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { matchesBoreSlope } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  layoutKey,
  type IWeaponLayout,
} from '@/components/gameplay/miniatureHierarchy/weaponLayouts';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockAdjustmentInput } from './stockAdjustment';

import { matchesStockWeapons } from './stockWeapons';

const reference = 'atlas-as7-d',
  model = 'atlas-r3';
const k = 'atlas-as7-k',
  k2 = 'atlas-as7-k2',
  s3 = 'atlas-as7-s3',
  d = 'atlas-as8-d';
export const ATLAS_STOCK_IDS: readonly string[] = [k, k2, s3, d];

function stock({ stockId: id, weapons }: IStockAdjustmentInput) {
  const laser = ['laser.er.s3'] as const;
  const gauss = ['gauss.s2'] as const;
  const streak = ['streak.srm.s1.r6'] as const;
  const ppc = ['ppc.s2', 'laser.s1'] as const;
  const leftK = [...laser, 'machine-gun.ams.s1'] as const;
  const leftS3 = [...ppc, 'machine-gun.ams.s1'] as const;
  const rightD = ['missile.mml.s2.r9', 'laser.er.s1'] as const;
  const leftD = ['rotary.s1.r5', 'laser.er.s1'] as const;
  if (
    id === k &&
    matchesStockWeapons(weapons, [
      [L.LEFT_ARM, leftK],
      [L.RIGHT_ARM, laser],
      [L.LEFT_TORSO, ['missile.lrm.s3.r20']],
      [L.RIGHT_TORSO, gauss],
      [L.CENTER_TORSO, ['pulse.s2', 'pulse.s2'], true],
    ])
  )
    return { styles: leftK, peer: laser };
  if (
    id === s3 &&
    matchesStockWeapons(weapons, [
      [L.LEFT_ARM, leftS3],
      [L.RIGHT_ARM, ppc],
      [L.LEFT_TORSO, ['missile.lrm.s2.r15']],
      [L.RIGHT_TORSO, gauss],
      [L.HEAD, ['laser.s1']],
    ])
  )
    return { styles: leftS3, peer: ppc };
  // The K2 relocates the K's single Gauss to the left of the Streak bank.
  if (
    id === k2 &&
    matchesStockWeapons(weapons, [
      [L.LEFT_ARM, laser],
      [L.RIGHT_ARM, laser],
      [L.LEFT_TORSO, [...gauss, ...streak]],
      [L.RIGHT_TORSO, streak],
    ])
  )
    return { styles: gauss, peer: gauss };
  if (
    id === d &&
    matchesStockWeapons(weapons, [
      [L.LEFT_ARM, ['ppc.light.s1']],
      [L.RIGHT_ARM, ['ppc.light.s1']],
      [L.LEFT_LEG, ['laser.s1']],
      [L.RIGHT_LEG, ['laser.s1']],
      [L.LEFT_TORSO, [...leftD, 'missile.mml.s2.r9']],
      [L.RIGHT_TORSO, rightD],
      [L.CENTER_TORSO, ['ppc.snub.s2']],
    ])
  )
    return { styles: leftD, peer: rightD };
}

/** Witness the measured pair on this detail level. A displaced plug, fitted
 * collar or different neighboring launcher requires fresh measurements. */
function plugs({ stockId, table, level }: IStockAdjustmentInput) {
  const studio = level === MountLevel.Studio;
  const arm = stockId === k || stockId === s3;
  function find(
    key: string,
    location: L,
    section: S,
    x: number,
    y: number,
    z: number,
    scale: number,
  ) {
    const seats = table.hardpoints.filter((s) => s.id === key);
    if (seats.length !== 1) return;
    const [seat] = seats;
    if (
      !isPrimarySeat(seat) ||
      !seat.customOnly ||
      seat.location !== location ||
      seat.section !== section ||
      seat.group !== G.Upper ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.anchor.seatId !== key ||
      seat.allowed ||
      seat.barrelFit ||
      seat.weaponLayouts ||
      seat.saddle ||
      seat.launcherGrade !== undefined
    )
      return;
    const rest = seat.anchor.rest;
    if (
      Math.hypot(
        rest.origin[0] - x,
        rest.origin[1] - y,
        rest.origin[2] - z,
        rest.scale - scale,
      ) < 1e-6
    )
      return seat;
  }
  const left = arm
    ? find(
        'la-front',
        L.LEFT_ARM,
        S.LEFT_FOREARM,
        -14.34375,
        studio ? -2.56827 : -2.628638,
        33.24375,
        0.902016,
      )
    : find(
        'lt-front',
        L.LEFT_TORSO,
        S.LEFT_TORSO,
        -9.95625,
        studio ? 2.809142 : 2.715998,
        44.71875,
        0.557375558,
      );
  const right = arm
    ? find(
        'ra-front',
        L.RIGHT_ARM,
        S.RIGHT_FOREARM,
        14.34375,
        studio ? -2.563133 : -2.653804,
        33.24375,
        0.902016,
      )
    : find(
        'rt-front',
        L.RIGHT_TORSO,
        S.RIGHT_TORSO,
        9.95625,
        studio ? 2.804218 : 2.727519,
        44.04375,
        1.110759494,
      );
  if (!left || !right) return;
  for (const seat of [left, right]) {
    const { forward, up } = seat.anchor.rest;
    if (
      seat.podFace ||
      seat.emptyCover ||
      seat.collarFront !== 1 ||
      forward.some((n, i) => n !== IDENTITY_FRAME.forward[i]) ||
      up.some((n, i) => n !== IDENTITY_FRAME.up[i])
    )
      return;
  }
  if (!arm) {
    const bank = find(
      'lt-front-2',
      L.LEFT_TORSO,
      S.LEFT_TORSO,
      -6.801476,
      studio ? 5.690263 : 5.701692,
      studio ? 43.345653 : 43.350224,
      0.74316741,
    );
    if (
      !bank?.podFace?.profile ||
      !bank.emptyCover ||
      bank.podFace.width !== 3.95 ||
      bank.podFace.front !== bank.collarFront ||
      bank.anchor.rest.forward[0] !== 0 ||
      bank.anchor.rest.forward[2] <= 0 ||
      !matchesBoreSlope(bank.anchor.rest, [0, -0.4])
    )
      return;
  }
  return { left, right };
}

function dimensions(mesh: readonly IMiniatureSurface[]) {
  const { lo, hi } = groupBounds(mesh, G.Upper);
  return { lo, hi, width: hi[0] - lo[0], center: (hi[0] + lo[0]) / 2 };
}

function fit(
  id: string,
  left: ISeatHardpoint,
  right: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  peer: readonly ModuleStyle[],
  level: MountLevel,
) {
  const { supports, weapons } = seatHardware(left, styles, level);
  const before = weapons.map(dimensions);
  const opposite = seatHardware(right, peer, level).weapons.map(dimensions);
  const { rest } = left.anchor;
  const [x, y, z] = rest.origin;
  const gap = before.length > 1 ? before[1].lo[0] - before[0].hi[0] : 0;
  const poses = before.map((b, i) => ({
    x: 0,
    z: 0,
    width: b.width,
    heel: b.lo[1] - y,
    native: dimensions(seatHardware(left, [styles[i]], level).weapons[0]).width,
  }));
  const [a, b, c] = poses;
  if (id === k2) {
    // Hold the inboard edge still, preserving the Streak bank's full gap.
    a.width = opposite[0].width;
    a.x = -(a.width - before[0].width) / 2;
  } else if (id === k) {
    a.width = opposite[0].width;
    b.x = ((a.width + b.width) / 2 + gap) / 2;
    a.x = -b.x;
  } else if (id === s3) {
    a.width = opposite[0].width;
    b.width = opposite[1].width;
    a.x = opposite[0].center - right.anchor.rest.origin[0];
    b.x = c.x = opposite[1].center - right.anchor.rest.origin[0];
    // Above the AMS, preserve the original gap including the offset sight.
    b.z =
      (before[2].hi[2] -
        z -
        ((before[1].lo[2] - z) * b.width) / before[1].width +
        gap) /
      2;
    c.z = -b.z;
  } else {
    // Mirror the outboard laser. Keep each center one original gap in from
    // the plate edge, leaving the same gap between the two housings.
    b.width = opposite[1].width;
    a.x = dimensions(supports).width / 2 - gap;
    b.x = -a.x;
    a.width = 2 * (a.x - b.x - gap) - b.width;
  }
  const plate = supports.length ? dimensions(supports) : undefined;
  if (
    poses.some(
      (p) =>
        !(p.width > 0) ||
        (plate &&
          (x + p.x <= plate.lo[0] ||
            x + p.x >= plate.hi[0] ||
            z + p.z <= plate.lo[2] ||
            z + p.z >= plate.hi[2])),
    )
  )
    return;
  const layout: IWeaponLayout = {
    slots: poses.map((p, i) => ({
      style: styles[i],
      frame: {
        ...IDENTITY_FRAME,
        origin: [p.x / rest.scale, p.heel / rest.scale, p.z / rest.scale],
        scale: p.width / p.native,
      },
    })),
  };
  return { layout, supports };
}

export function atlasHardware(
  input: IStockAdjustmentInput,
): typeof seatHardware | undefined {
  const { referenceId, modelId, donorId, stockId, level, table } = input;
  if (
    referenceId !== reference ||
    donorId !== reference ||
    modelId !== model ||
    table.chassisId !== model ||
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    table.configuration !== C.BIPED ||
    table.rigid
  )
    return;
  const plan = stock(input);
  if (!plan) return;
  const pair = plugs(input);
  if (!pair) return;
  const proposal = fit(
    stockId,
    pair.left,
    pair.right,
    plan.styles,
    plan.peer,
    level,
  );
  if (!proposal) return;
  const key = layoutKey(plan.styles);
  return (seat, styles, l) => {
    if (seat !== pair.left || l !== level || layoutKey(styles) !== key)
      return seatHardware(seat, styles, l);
    // Only the child frames change. Keep the shared plate from the original
    // layout, even when the opposite reference has been lost to damage.
    const result = seatHardware(
      { ...seat, weaponLayouts: [proposal.layout] },
      styles,
      l,
    );
    return { ...result, supports: proposal.supports };
  };
}
