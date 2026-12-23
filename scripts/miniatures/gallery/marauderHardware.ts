/**
 * The unlabelled Marauder's left armor patch is narrower than its right
 * gun collar. On the two paired Streak designs the left rack still fits
 * at the right rack's scale, just outside the central torso cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  frameErrors,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointFacing,
  HEEL_INSET,
  isBareShoulder,
  isPrimarySeat,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockAdjustmentInput } from './stockAdjustment';

import { seatContact } from './seats';
import { matchesStockWeapons } from './stockWeapons';

const donor = 'marauder-mad-3r';
const model = 'marauder-neutral';
const laser = 'marauder-mad-9m',
  ppc = 'marauder-mad-9m2';
export const MARAUDER_STOCK_IDS: readonly string[] = [laser, ppc];
const rack = 'streak.srm.s1.r6';

function stock({ stockId, weapons }: IStockAdjustmentInput) {
  if (!MARAUDER_STOCK_IDS.includes(stockId)) return false;
  const arms =
    stockId === laser
      ? (['laser.er.s3', 'laser.er.s3'] as const)
      : (['ppc.heavy.s3'] as const);
  return matchesStockWeapons(weapons, [
    [L.LEFT_ARM, arms],
    [L.RIGHT_ARM, arms],
    [L.LEFT_TORSO, [rack]],
    [L.RIGHT_TORSO, [rack]],
  ]);
}

// The closest clearance at the inboard edge is less than 0.005 body units.
// Bind the fit to the measured shoulder pair and the corresponding cut.
function measuredPair({ table, level }: IStockAdjustmentInput) {
  const studio = level === MountLevel.Studio;
  const cuts = table.sectionCuts?.filter((c) => c.section === S.LEFT_TORSO);
  if (cuts?.length !== 1) return;
  const [cut] = cuts;
  const wall = studio ? -7.044307250976563 : -7.0460229492187505;
  if (
    cut.group !== G.Upper ||
    cut.mode !== SectionCutMode.CLIP_AND_CAP ||
    !cut.clipBounds ||
    !cut.bounds ||
    cut.plane.normal[0] !== -1 ||
    cut.plane.normal[1] !== 0 ||
    cut.plane.normal[2] !== 0 ||
    !(Math.abs(cut.plane.point[0] - wall) < 1e-6)
  )
    return;

  function plug(key: string, location: L, section: S) {
    const choices = table.hardpoints.filter(
      (s) =>
        s.id === key ||
        (s.location === location && s.facing === HardpointFacing.FRONT),
    );
    if (choices.length !== 1) return;
    const [seat] = choices;
    if (
      seat.id !== key ||
      !isPrimarySeat(seat) ||
      seat.anchor.seatId !== key ||
      seat.location !== location ||
      seat.section !== section ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.group !== G.Upper ||
      seat.customOnly !== true ||
      seat.collarFront !== 1 ||
      seat.allowed ||
      seat.emptyCover ||
      seat.podFace ||
      seat.saddle ||
      seat.weaponLayouts ||
      seat.launcherGrade !== undefined
    )
      return;
    const { rest } = seat.anchor;
    if (
      frameErrors(rest).length ||
      rest.forward[1] < 1 - 1e-12 ||
      rest.up[2] < 1 - 1e-12
    )
      return;
    return seat;
  }
  const left = plug('lt-front', L.LEFT_TORSO, S.LEFT_TORSO);
  const right = plug('rt-front', L.RIGHT_TORSO, S.RIGHT_TORSO);
  if (!left || !isBareShoulder(left) || !right?.barrelFit) return;
  const a = left.anchor.rest,
    b = right.anchor.rest;
  const { width, height, front, ...constraints } = right.barrelFit;
  if (Object.values(constraints).some((v) => v !== undefined)) return;
  if (
    Math.hypot(
      a.origin[0] + 8.8515625,
      a.origin[1] - (studio ? 1.8758391884912418 : 1.8821882752527164),
      a.origin[2] - 46.1890625,
      a.scale - 0.8963607594936708,
      b.origin[0] - 6.343019008636475,
      b.origin[1] - 4.069752240978479,
      b.origin[2] - 45.8066700797567,
      b.scale - 1.1124,
      width - 2.9955945904541172,
      height - 2.995594916515067,
      front - 7.368203499173841,
    ) < 1e-6
  )
    return { left, right, bounds: cut.bounds };
}

export function marauderHardware(
  input: IStockAdjustmentInput,
): typeof seatHardware | undefined {
  const { referenceId, donorId, modelId, table, level, levels } = input;
  if (
    referenceId !== donor ||
    donorId !== donor ||
    modelId !== model ||
    table.version !== 1 ||
    table.chassisId !== model ||
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    table.configuration !== C.BIPED ||
    table.rigid ||
    (level !== MountLevel.Studio && level !== MountLevel.Board) ||
    (levels && levels[level]?.table !== table) ||
    !stock(input)
  )
    return;
  const pair = measuredPair(input);
  if (!pair) return;
  const { left, right } = pair;
  const { scale } = right.anchor.rest;
  const [x, y, z] = seatContact(left);
  // Keep the measured armor depth. Moving outboard clears the torso seam,
  // and lowering the rack keeps the complete heel inside the sloping plate.
  const frame: IFrame = {
    ...left.anchor.rest,
    origin: [x - 0.095, y - scale * HEEL_INSET, z - 0.25],
    scale,
  };
  const fitted = seatHardware(
    { ...left, anchor: { ...left.anchor, rest: frame } },
    [rack],
    level,
    { tonnage: input.tonnage, chassisId: table.chassisId },
  );
  const { lo, hi } = groupBounds(fitted.weapons[0], left.group);
  if (!inBounds(...lo, pair.bounds) || !inBounds(...hi, pair.bounds)) return;
  return (seat, styles, detail, sizing) => {
    if (
      seat !== left ||
      detail !== level ||
      styles.length !== 1 ||
      styles[0] !== rack
    )
      return seatHardware(seat, styles, detail, sizing);
    return { ...fitted, slotFrames: [frame] };
  };
}
