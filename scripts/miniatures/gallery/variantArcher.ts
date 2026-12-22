/**
 * Offline stock fittings on the unlabelled 70-ton Archer. These adapt the
 * existing carrier only. No extra printed weapon is identified or removed.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  ChassisSource,
  HardpointFacing,
  HEEL_INSET,
  isBareShoulder,
  type ISeatHardpoint,
  isPrimarySeat,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { layoutKey } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockAdjustmentInput } from './stockAdjustment';
import type { IRemoval } from './types';

import {
  chestRockets,
  singleRearLaser,
  splitBay,
  stackedWrist,
} from './archerVariantHardware';
import { pairedBarrel } from './barrels';
import { pairedBoardSocket } from './pods';
import { pairedRemovals, collarMatches } from './registration';
import { matchesStockWeapons } from './stockWeapons';

const reference = 'archer-arc-2r',
  model = 'archer-primitive';
const rear = 'archer-arc-2rb',
  wrist = 'archer-arc-5s',
  racks = 'archer-arc-6w';
export const ARCHER_STOCK_IDS: readonly string[] = [rear, wrist, racks];
const mixed = ['pulse.s2', 'streak.srm.s1.r2'] as const;
const rockets = ['rocket.s3.r20', 'rocket.s3.r20'] as const;
const sides = [
  ['l', L.LEFT_ARM, S.LEFT_FOREARM, L.LEFT_TORSO, S.LEFT_TORSO],
  ['r', L.RIGHT_ARM, S.RIGHT_FOREARM, L.RIGHT_TORSO, S.RIGHT_TORSO],
] as const;

/** Require the complete loadout, including facing and both matching sides. */
function matchesStock(id: string, weapons: IStockAdjustmentInput['weapons']) {
  if (id === rear)
    return matchesStockWeapons(weapons, [
      [L.LEFT_ARM, ['laser.s2']],
      [L.RIGHT_ARM, ['laser.s2']],
      [L.CENTER_TORSO, ['laser.s2'], true],
      [L.LEFT_TORSO, ['missile.lrm.s3.r20']],
      [L.RIGHT_TORSO, ['missile.lrm.s3.r20']],
    ]);
  if (id === wrist)
    return matchesStockWeapons(weapons, [
      [L.LEFT_ARM, mixed],
      [L.RIGHT_ARM, mixed],
      [L.CENTER_TORSO, ['pulse.s2', 'pulse.s2'], true],
      [L.LEFT_TORSO, ['missile.lrm.s2.r15', 'missile.narc.s1']],
      [L.RIGHT_TORSO, ['missile.lrm.s2.r15']],
    ]);
  return (
    id === racks &&
    matchesStockWeapons(weapons, [
      [L.LEFT_ARM, ['laser.s2', 'laser.s2']],
      [L.RIGHT_ARM, ['laser.s2', 'laser.s2']],
      [L.CENTER_TORSO, ['rocket.s2.r10', 'rocket.s2.r10'], true],
      [L.LEFT_TORSO, [...rockets, ...rockets]],
      [L.RIGHT_TORSO, [...rockets, ...rockets]],
    ])
  );
}

/** The two forearm sleeves and shoulder banks must match their original
 * cut on both meshes. The rear uses the donor layout because neither
 * mesh exposes separable rear bores. */
function measuredCarrier({ levels, table, level }: IStockAdjustmentInput) {
  if (!levels || levels[level].table !== table) return false;
  const { studio, board } = levels;
  const pairs = pairedRemovals(studio.removals, board.removals);
  if (
    pairs.size !== 4 ||
    studio.removals.length !== 4 ||
    board.removals.length !== 4
  )
    return false;
  const low: IRemoval[] = [];
  for (const [b, a] of pairs) {
    if (a.rear || a.kind !== b.kind) return false;
    if (a.kind === 'trim') {
      const axis = pairedBarrel(b, a);
      if (!axis) return false;
      low.push({ ...b, axis });
    } else {
      const socket = pairedBoardSocket(b, a);
      if (
        a.kind !== 'wells' ||
        a.openings !== 20 ||
        !a.face?.wells ||
        socket.face !== a.face
      )
        return false;
      low.push(socket);
    }
  }
  for (const [row, roots] of [
    [studio, studio.removals],
    [board, low],
  ] as const) {
    const { hardpoints } = row.table;
    const placements = row.stockPlacements;
    const matches = collarMatches(roots, hardpoints, placements);
    if (
      matches.size !== 4 ||
      placements.length !== 6 ||
      placements.filter(
        (p) => p.hardpointId === 'ct-rear' && p.style === 'laser.s2',
      ).length !== 2
    )
      return false;
    for (const [seat, root] of matches) {
      if (
        !placements.some(
          (p) =>
            p.hardpointId === seat.id &&
            p.style === (root.axis ? 'laser.s2' : 'missile.lrm.s3.r20'),
        )
      )
        return false;
    }
  }
  return true;
}

/** Bind the alternate hardware to the exact primary seats of this carrier.
 * An arbitrary loadout uses the original table without this stock resolver. */
export function archerHardware(
  input: IStockAdjustmentInput,
): typeof seatHardware | undefined {
  const {
    referenceId,
    donorId,
    modelId,
    table,
    stockId: id,
    level,
    weapons,
  } = input;
  if (
    referenceId !== reference ||
    donorId !== reference ||
    modelId !== model ||
    table.chassisId !== model ||
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    table.configuration !== C.BIPED ||
    !matchesStock(id, weapons) ||
    !measuredCarrier(input)
  )
    return;
  const seat = (key: string) =>
    table.hardpoints.find(
      (s) =>
        s.id === key &&
        isPrimarySeat(s) &&
        s.customOnly &&
        !s.allowed &&
        !s.weaponLayouts &&
        !s.saddle,
    );
  const replacements = new Map<
    ISeatHardpoint,
    {
      styles: readonly ModuleStyle[];
      hardware: ReturnType<typeof seatHardware>;
    }
  >();
  if (id === rear) {
    const ct = seat('ct-rear');
    if (
      !ct ||
      ct.location !== L.CENTER_TORSO ||
      ct.section !== S.CENTER_TORSO ||
      ct.facing !== HardpointFacing.REAR ||
      ct.anchor.rest.forward[1] !== -1 ||
      ct.podFace ||
      ct.barrelFit ||
      ct.emptyCover ||
      ct.collarFront === undefined
    )
      return;
    replacements.set(ct, {
      styles: ['laser.s2'],
      hardware: singleRearLaser(ct, level),
    });
  } else
    for (const [side, armLocation, armSection, location, section] of sides) {
      if (id === wrist) {
        const arm = seat(side + 'a-front');
        const fit = arm?.barrelFit;
        if (
          !arm ||
          arm.location !== armLocation ||
          arm.section !== armSection ||
          arm.facing !== HardpointFacing.FRONT ||
          !fit ||
          fit.estimated ||
          fit.rim ||
          fit.socketRadius ||
          fit.sleeveWells ||
          fit.housingScale ||
          fit.height <= fit.width ||
          fit.front <= HEEL_INSET ||
          arm.podFace ||
          arm.emptyCover
        )
          return;
        replacements.set(arm, {
          styles: mixed,
          hardware: stackedWrist(arm, mixed, level),
        });
      } else {
        const bay = seat(side + 't-front'),
          chest = seat(side + 't-front-2');
        const face = bay?.podFace,
          profile = face?.profile;
        if (
          !bay ||
          !face ||
          !profile ||
          profile.wells?.length !== 20 ||
          face.height <= face.width ||
          Object.keys(profile).some((k) => k !== 'wells' && k !== 'outline') ||
          bay.location !== location ||
          bay.section !== section ||
          bay.facing !== HardpointFacing.FRONT ||
          bay.anchor.rest.forward[2] <= 0 ||
          !bay.emptyCover ||
          bay.emptyCover.retainDoor ||
          !chest ||
          !isBareShoulder(chest) ||
          chest.section !== section ||
          chest.location !== location ||
          chest.anchor.rest.forward[1] !== 1 ||
          chest.launcherGrade !== undefined ||
          Math.abs(chest.anchor.rest.origin[0] - bay.anchor.rest.origin[0]) >
            chest.anchor.rest.scale ||
          chest.anchor.rest.origin[2] >= bay.anchor.rest.origin[2]
        )
          return;
        replacements.set(bay, {
          styles: rockets,
          hardware: splitBay(bay, level),
        });
        replacements.set(chest, {
          styles: rockets,
          hardware: chestRockets(chest, bay, level),
        });
      }
    }
  return (s, styles, l) => {
    const entry = replacements.get(s);
    if (!entry || l !== level || layoutKey(entry.styles) !== layoutKey(styles))
      return seatHardware(s, styles, l);
    const fit = entry.hardware;
    if (styles[0] === entry.styles[0]) return fit;
    return {
      ...fit,
      weapons: fit.weapons.slice().reverse(),
      slotFrames: fit.slotFrames?.slice().reverse(),
    };
  };
}
