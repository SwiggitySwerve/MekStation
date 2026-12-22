/**
 * Fit a replacement over a molded cheek bank without attributing its
 * openings to stock weapons or modifying the artist's original triangles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { rackShape } from '@/components/gameplay/miniatureAssets/weapons/racks';
import {
  HardpointFacing,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryPrint } from './selection';

import { fitBlankPanel } from './blankPanel';
import {
  cheekPockets,
  type ICheekBank as IPockets,
  type ICheekPlate,
} from './cheekPockets';
import {
  fitHangingArms,
  pairedHangingArms,
  type IHangingArms,
} from './cutsHangingArm';
import { makeSeat, seatContact } from './seats';
import { removalShortfall } from './stripCandidates';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

interface IFittedCheek extends ICheekPlate {
  readonly arms?: IHangingArms;
}
export type ICheekBank = { [K in keyof IPockets]: IFittedCheek };

const location = L.LEFT_TORSO;

export function pairedCheekBank({
  geometry,
  score,
  stock,
  stockId,
  studio,
  board,
}: IGalleryPrint): ICheekBank | undefined {
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    score.identified ||
    score.paired
  )
    return;
  const status = stock.find((s) => s.id === stockId)?.status;
  if (!status || status.issues) return;
  const launchers = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (
    launchers.length !== 2 ||
    launchers.some(
      (w) => w.location !== location || w.isRearMounted !== false,
    ) ||
    status.weapons.filter((w) => w.location === location && !w.isRearMounted)
      .length !== 2
  )
    return;
  const [large, small] = launchers.map((w) => parseStyle(w.style));
  if (
    large.variant !== 'lrm' ||
    small.variant !== 'srm' ||
    large.rating !== 20 ||
    small.rating !== 6
  )
    return;
  const warning = removalShortfall(
    { location, rear: false, openings: launcherOpenings(launchers[0].style) },
    0,
    1,
  );
  for (const { strip, paired } of [studio, board])
    if (
      paired.length ||
      strip.removals.length ||
      strip.warnings.filter((w) => w === warning).length !== 2
    )
      return;
  const high = studio.strip.surfaces,
    low = board.strip.surfaces;
  const bank = cheekPockets(high, low);
  if (!bank) return;
  const arms = pairedHangingArms(high, low);
  return arms
    ? {
        studio: { ...bank.studio, arms: arms.studio },
        board: { ...bank.board, arms: arms.board },
      }
    : bank;
}

function placeLaunchers(
  seats: readonly ISeatHardpoint[],
  plate: ICheekPlate,
): readonly ISeatHardpoint[] {
  const flank = seats.filter(
    (s) => s.location === location && s.facing === HardpointFacing.FRONT,
  );
  const [seat] = flank;
  if (
    flank.length !== 1 ||
    seat.section !== S.LEFT_TORSO ||
    seat.group !== G.Upper ||
    seat.podFace ||
    seat.saddle ||
    seat.barrelFit ||
    seat.emptyCover ||
    seat.weaponLayouts
  )
    return seats;
  const { at, forward, up, width, height, relief } = plate;
  const atShoulder = seatContact(seat);
  const outer = at[0] + Math.min(...plate.outline.map(([x]) => x));
  if (atShoulder[0] >= outer || Math.abs(atShoulder[2] - at[2]) > height / 2)
    return seats;
  const choice = {
    score: 0,
    forward,
    up,
    sample: { ...seat, at, incidence: 1, pixel: 0 },
  };
  const scale = width / rackShape({ variant: 'lrm', size: 3, rating: 20 }).w;
  const panel = fitBlankPanel(
    makeSeat({ ...choice, scale }, seat.id + '-2'),
    width,
    height,
    relief,
  );
  const outline = plate.outline.map(
    ([x, z]) => [x / scale, z / scale] as const,
  );
  const bank = {
    ...panel,
    podFace: {
      ...panel.podFace!,
      profile: { outline, shieldClearance: plate.shieldClearance / scale },
    },
  };
  // Keep the existing socket ID and bearing for the second, smaller
  // rack so the board fitter can find the same shoulder as the studio.
  const shoulder = makeSeat(
    {
      ...choice,
      sample: { ...choice.sample, at: atShoulder },
      forward: seat.anchor.rest.forward,
      up: seat.anchor.rest.up,
      scale: Math.min(scale * 0.75, seat.anchor.rest.scale),
    },
    seat.id,
  );
  return [...seats.map((s) => (s === seat ? shoulder : s)), bank];
}

export function fitCheekBank(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  plate?: IFittedCheek,
):
  | {
      cuts: readonly ISectionCut[];
      place(seats: readonly ISeatHardpoint[]): readonly ISeatHardpoint[];
    }
  | undefined {
  if (!plate) return;
  const head = cuts.find((c) => c.section === S.HEAD);
  const flank = cuts.filter((c) => c.section === S.LEFT_TORSO);
  const [side] = flank;
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.plane.normal[2] !== 1 ||
    flank.length !== 1 ||
    side.bounds ||
    side.group !== G.Upper ||
    side.mode !== SectionCutMode.CLIP_AND_CAP ||
    side.plane.normal[0] !== -1
  )
    return;
  const xs = plate.outline.map(([x]) => plate.at[0] + x);
  const inner = Math.max(...xs),
    wall = side.plane.point[0];
  if (wall <= Math.min(...xs) || wall >= inner || inner >= head.bounds.lo[0])
    return;
  // The old cut leaves the inner column on the center torso. Move only
  // as far as a closed seam needs, always outside the head's own cut.
  const check = createSectionGeometryCheck(body);
  for (let x = inner; x < head.bounds.lo[0]; x += plate.width / 60) {
    const cut: ISectionCut = {
      ...side,
      plane: { ...side.plane, point: [x, 0, 0] },
    };
    if (check(cut).length) continue;
    const adjusted = cuts.map((c) => (c === side ? cut : c));
    if (closedCascade(body, adjusted, cut, C.BIPED))
      return {
        cuts: fitHangingArms(body, adjusted, plate.arms),
        place: (seats) => placeLaunchers(seats, plate),
      };
  }
}
