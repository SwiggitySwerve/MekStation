/**
 * Check independent arm inserts on the original stock prints.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IBarrelAxis } from './barrelAxis';
import type { IGalleryRoster, rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  supportedArmRoots,
  type IArmStrips,
} from './armBatteryProof';
import { stripArmSleeves } from './armSleeves';
import { stripBankChin } from './bankChin';
import { pairedBarrel } from './barrels';
import { pairedBoxEmitters } from './boxEmitters';
import { pairedConvergingArms } from './convergingArms';
import { diagonalArmCap } from './diagonalArmCap';
import { pairedForearmInserts } from './forearmInserts';
import { pairedOffsetBarrels } from './offsetBarrels';
import { pairedPulseCarrier } from './pulseCarrier';
import { pairedRemovals } from './registration';
import { stripGalleryWeapons } from './strip';
import { removalShortfall } from './stripCandidates';
import { pairedUnderhandLaser } from './underhandLaser';
import { pairedUnderslungLens } from './underslungLens';

export interface IClusterInput {
  readonly studio: IStripResult['surfaces'];
  readonly board: IStripResult['surfaces'];
  readonly geometry: IGalleryGeometry;
  readonly identified: boolean;
  readonly roster: IGalleryRoster;
  readonly status: ReturnType<typeof rosterStatus>;
}
export interface IClusterFit extends IArmStrips {
  readonly boardAxes?: ReadonlyMap<IRemoval, IBarrelAxis>;
}

function armStyles({ status, identified }: IClusterInput) {
  if (status.issues) return false;
  return batteryArms.every((location, i) => {
    const guns = status.weapons.filter((w) => w.location === location);
    const styles = identified
      ? ['laser.er.s2', 'pulse.s2', 'laser.s2']
      : i === 0
        ? ['pulse.s3', 'pulse.s2', 'pulse.s2']
        : ['pulse.s3', 'pulse.s2'];
    return (
      guns.length === styles.length &&
      guns.every((w, j) => w.isRearMounted === false && w.style === styles[j])
    );
  });
}

function withoutArms(
  original: IStripResult['surfaces'],
  strip: IStripResult,
  input: IClusterInput,
) {
  const other = strip.removals.filter((r) => !batteryArms.includes(r.location));
  const warnings = strip.warnings.slice();
  for (const location of batteryArms) {
    const claims = strip.removals.filter((r) => r.location === location);
    const count = location === L.LEFT_ARM || input.identified ? 3 : 2;
    const warning = removalShortfall(
      { location, rear: false },
      claims.length,
      count,
    );
    const index = warnings.indexOf(warning);
    if (
      index < 0 ||
      claims.length !== (input.identified ? 0 : 1) ||
      claims.some((r) => r.rear || r.openings)
    )
      return;
    warnings.splice(index, 1);
  }
  if (input.identified) return { ...strip, warnings };
  // The generic arm pass can take an articulated finger or unbored armor.
  // Replay the remaining stock work, keeping every original non-arm edit.
  const loadout = input.roster.loadout.filter(
    (w) => !w.location || !batteryArms.includes(w.location),
  );
  const result = stripGalleryWeapons(original, input.geometry, loadout);
  if (
    !isDeepStrictEqual(other, result.removals) ||
    !isDeepStrictEqual(warnings, result.warnings)
  )
    return;
  return {
    ...result,
    warnings: [
      ...warnings,
      removalShortfall({ location: L.RIGHT_ARM, rear: false }, 0, 2),
    ],
  };
}

/** Both triangular banks have one common back plate depth. Decimation
 * can shift the scale of the entire print. All six support planes, original
 * tips, directions and sizes must independently confirm one correction. */
function registeredBanks(
  high: IStripResult,
  low: IStripResult,
  input: IClusterInput,
): IClusterFit | undefined {
  const studio = supportedArmRoots(high, [3, 3]);
  const board = studio && supportedArmRoots(low, [3, 3]);
  if (!studio || !board) return;
  const pairs = pairedRemovals(studio, board);
  if (pairs.size !== 6) return;
  const flat = (rows: readonly IRemoval[]) =>
    rows.every(
      (r) => Math.abs(r.center[1] - rows[0].center[1]) < 0.001 * r.width,
    );
  if (!flat(studio) || !flat(board)) return;
  const scale = board[0].center[1] / studio[0].center[1];
  if (!(Math.abs(scale - 1) < 0.01)) return;
  const boardAxes = registerAxes(pairs, scale);
  if (!boardAxes) return;
  // An independent chin and its three neighboring chest guns may share
  // that scale. Preserve the arm work alone if any other bore disagrees.
  const chin = stripBankChin(high, input.studio, input.status);
  const coarse = chin && stripBankChin(low, input.board, input.status);
  if (chin && coarse) {
    const all = pairedRemovals(chin.removals, coarse.removals);
    const axes = all.size === 10 && registerAxes(all, scale);
    if (axes) return { high: chin, low: coarse, boardAxes: axes };
  }
  return { high, low, boardAxes };
}

function registerAxes(pairs: ReadonlyMap<IRemoval, IRemoval>, scale: number) {
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  for (const [b, s] of pairs) {
    const axis = s.axis;
    if (!axis) return;
    const [x, y, z] = axis.frame.origin;
    const origin: FrameVec3 = [x * scale, y * scale, z * scale];
    const adjusted = {
      frame: { ...axis.frame, origin },
      width: axis.width * scale,
      height: axis.height * scale,
      reach: axis.reach * scale,
    };
    if (!pairedBarrel(b, { ...s, axis: adjusted })) return;
    boardAxes.set(b, adjusted);
  }
  return boardAxes;
}

export function pairedArmClusters(
  base: IArmStrips,
  input: IClusterInput,
): IClusterFit | undefined {
  if (!armStyles(input)) {
    if (!input.identified) return;
    const pair =
      pairedForearmInserts(base, input) ??
      pairedBoxEmitters(base, input.status) ??
      pairedOffsetBarrels(base, input) ??
      pairedConvergingArms(base, input) ??
      pairedPulseCarrier(base, input) ??
      pairedUnderhandLaser(base, input);
    if (pair) return pair;
    const lens = pairedUnderslungLens(
      base,
      input.board,
      input.geometry,
      input.status,
    );
    if (!lens) return;
    const right = input.status.weapons.filter(
      (w) => w.location === L.RIGHT_ARM,
    );
    return right[0]?.style === 'ppc.er.s2' && right[1]?.style === 'ppc.emp.s3'
      ? (diagonalArmCap(lens, input.studio, input.board) ?? lens)
      : lens;
  }
  const observe = (original: IStripResult['surfaces'], strip: IStripResult) => {
    const clean = withoutArms(original, strip, input);
    return clean && stripArmSleeves(clean, input.identified);
  };
  const high = observe(input.studio, base.high);
  const low = high && observe(input.board, base.low);
  if (!high || !low) return;
  return input.identified
    ? registeredBanks(high, low, input)
    : confirmedArmStrips(high, low, [3, 0]);
}
