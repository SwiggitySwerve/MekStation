/**
 * A gun beneath an articulated wrist can have a clear bore while the
 * replacement's flared nozzle cuts through the palm above it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { isBellNozzle } from '@/components/gameplay/miniatureAssets/fitBarrel';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  MODULE_STYLES,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons/styles';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MIN_HOUSING_SCALE } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { fitBlankShoulders } from './blankShoulders';
import type { fitShoulderBrackets } from './shoulderBrackets';

import { crosses, meshTree } from '../mounts/checks';
import { armNeighbors, supportedShoulder } from './armLinks';
import { matchesBarrel } from './barrels';
import { armShellCut } from './clawArms';
import { selectsExactly } from './cutsShell';
import { supportedHand } from './repairArm';
import { backs } from './stripCandidates';
import { fingersAtPalm } from './stripClaw';
import { stripMesh, type IStripMesh } from './stripMesh';
import { fragmentTree } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';
import { clearWrist } from './wristClearance';

type Input = Omit<Parameters<typeof fitShoulderBrackets>[0], 'seats'>;
type Shell = IStripMesh['shells'][number];
const sides = [
  [-1, L.LEFT_ARM, S.LEFT_HAND, S.LEFT_FOREARM, S.LEFT_UPPER_ARM, S.LEFT_TORSO],
  [
    1,
    L.RIGHT_ARM,
    S.RIGHT_HAND,
    S.RIGHT_FOREARM,
    S.RIGHT_UPPER_ARM,
    S.RIGHT_TORSO,
  ],
] as const;

/** Follow the three knuckles, their pins and tips back to a single
 * wrist. Only the shoulder may touch the common central casting. */
function traceArm(mesh: IStripMesh, surfaces: Input['surfaces'], sign: number) {
  const contacts = new StripSupports(mesh);
  const onSide = (s: Shell) => (sign < 0 ? s.hi[0] < 0 : s.lo[0] > 0);
  const candidates = [];
  for (const palm of mesh.shells.filter(onSide)) {
    const nearby = contacts.neighbors(palm.id);
    if (nearby.length !== 7) continue;
    for (const wrist of nearby) {
      const fingers = fingersAtPalm(contacts, palm.id, wrist);
      if (!fingers) continue;
      const fist = [
        palm.id,
        ...nearby.filter((n) => n !== wrist),
        ...fingers.values(),
      ].map((id) => mesh.shells[id]);
      candidates.push({ fist, wrist: mesh.shells[wrist] });
    }
  }
  if (candidates.length !== 1) return;
  const [{ fist, wrist }] = candidates;
  const adjacent = armNeighbors(mesh, contacts, [wrist]).filter(
    (s) => !fist.includes(s),
  );
  const shoulders = adjacent.filter((s) =>
    contacts.neighbors(s.id).some((n) => !onSide(mesh.shells[n])),
  );
  if (shoulders.length !== 1) return;
  const housing = adjacent.filter((s) => s !== shoulders[0]);
  const links = [wrist, ...housing];
  const reach = [...links, ...fist];
  const whole = [...reach, ...shoulders];
  if (!whole.every(onSide) || !supportedHand(mesh, fist, links, surfaces, 0))
    return;
  const joint = supportedShoulder(surfaces, mesh, contacts, whole, reach);
  if (!joint || joint.sockets.length !== 1) return;
  const [core] = joint.sockets;
  if (core.lo[0] >= 0 || core.hi[0] <= 0) return;
  return { fist, reach, whole, housing, core };
}

/** Narrow only those bells which actually cross a digit or the palm.
 * Keep the measured axis, heel, tip and original stock profile. */
function fitNozzles(
  seat: ISeatHardpoint,
  level: MountLevel,
  stock: ModuleStyle,
  hand: ReturnType<typeof fragmentTree>,
  support: ReturnType<typeof fragmentTree>,
) {
  const fit = seat.barrelFit;
  if (!fit || fit.housingScale || fit.rim || seat.weaponLayouts) return seat;
  const gun = (s: ISeatHardpoint, style: ModuleStyle) =>
    meshTree(seatHardware(s, [style], level).weapons[0]);
  const housingStyles = MODULE_STYLES.filter(
    (style) =>
      style !== stock && isBellNozzle(style) && crosses(hand, gun(seat, style)),
  );
  if (!housingStyles.length) return seat;
  // Try the least reduction first and check the actual projected mesh
  // at every step. A floating nozzle is never a valid clearance fix.
  for (
    let housingScale = 1 - 1 / 32;
    housingScale >= MIN_HOUSING_SCALE;
    housingScale -= 1 / 32
  ) {
    const candidate = {
      ...seat,
      barrelFit: { ...fit, housingScale, housingStyles },
    };
    if (
      housingStyles.every((style) => {
        const mesh = gun(candidate, style);
        return !crosses(hand, mesh) && crosses(support, mesh);
      })
    )
      return candidate;
  }
  return seat;
}

export function fitWristGuns(
  { surfaces, geometry, cuts, paired, stock }: Input,
  level: MountLevel,
  warnings: string[],
): ReturnType<typeof fitBlankShoulders> {
  const { configuration, sections } = geometry;
  if (
    geometry.rigid ||
    configuration !== C.BIPED ||
    !sides.every(([, , hand]) => sections.includes(hand))
  )
    return;
  const arm = (m: { location?: L }) => m.location && isArmLocation(m.location);
  const removals = paired.filter(arm);
  const mounts = stock.filter(arm);
  const [root] = removals;
  if (
    removals.length !== 1 ||
    root.kind !== 'shell' ||
    root.rear ||
    !root.axis ||
    root.openings ||
    mounts.length !== 1 ||
    mounts[0].location !== root.location ||
    mounts[0].isRearMounted !== false
  )
    return;
  const style = weaponModuleStyle(mounts[0]);
  if (!style) return;
  const mesh = stripMesh(surfaces, G.Upper);
  const check = createSectionGeometryCheck(surfaces);
  const result = cuts.slice();
  let core: Shell | undefined,
    armed: ReturnType<typeof traceArm>,
    plate: Shell | undefined;
  for (const [sign, location, hand, forearm, upper, torso] of sides) {
    const chain = traceArm(mesh, surfaces, sign);
    if (!chain || (core && core !== chain.core)) return;
    core = chain.core;
    if (location === root.location) {
      plate = chain.housing.find((s) => backs(mesh, s, root));
      if (!plate) return;
      armed = chain;
    } else if (chain.housing.length) return;
    for (const [section, parts] of [
      [hand, chain.fist],
      [forearm, chain.reach],
      [upper, chain.whole],
    ] as const) {
      const prior = cuts.filter((c) => c.section === section);
      if (prior.length !== 1 || prior[0].group !== G.Upper) return;
      const cut = armShellCut(
        section,
        parts,
        section === upper ? sign : undefined,
      );
      if (!selectsExactly(surfaces, mesh, cut, parts) || check(cut).length)
        return;
      result[result.indexOf(prior[0])] = cut;
    }
    const wall = cuts.find((c) => c.section === torso);
    if (!wall || !closedCascade(surfaces, result, wall, configuration)) return;
  }
  if (!armed || !plate) return;
  const palm = fragmentTree(mesh, armed.fist),
    support = fragmentTree(mesh, armed.housing);
  const forearm =
    root.location === L.LEFT_ARM ? S.LEFT_FOREARM : S.RIGHT_FOREARM;
  const axis = root.axis;
  const wrist = {
    mesh,
    surfaces,
    level,
    hand: palm,
    support,
    plate: plate.id,
    stock: style,
    warnings,
  };
  return {
    cuts: result,
    place: (seats) =>
      seats.map((seat) =>
        seat.location === root.location &&
        seat.facing === HardpointFacing.FRONT &&
        seat.section === forearm &&
        matchesBarrel(seat, axis)
          ? clearWrist(fitNozzles(seat, level, style, palm, support), wrist)
          : seat,
      ),
  };
}
