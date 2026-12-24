/**
 * Corroborate measurements against the second mesh of the same artist print.
 * Never transfer triangle indices, cuts or a muzzle from another appearance.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { measureLevel } from './measure';
import type { IGalleryRoster, rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { pairedArcherArmLasers } from './archerArmLasers';
import { pairedArmBatteries } from './armBatteries';
import { pairedArmCannon } from './armCannon';
import { pairedArmClusters } from './armClusters';
import { pairedArmLiners } from './armLiners';
import { pairedBeltGuns } from './beltGuns';
import { pairedBladePrint } from './bladePrint';
import { relieveBoardSockets } from './boardSocketRelief';
import { pairedCappedRack } from './cappedRack';
import { pairedCarrierRacks } from './carrierRacks';
import { pairedChestAms } from './chestAms';
import { confirmedChestBanks } from './chestBanks';
import { pairedChestCollars } from './chestCollars';
import { pairedChestLasers } from './chestLasers';
import { pairedChestPairs } from './chestPairs';
import { pairedChestRows } from './chestRows';
import { pairedChestShafts } from './chestShafts';
import { pairedChinRack } from './chinRack';
import { pairedClintOutlets } from './clintOutlets';
import { galleryCutPlan } from './cuts';
import { pairedDiagonalBank } from './diagonalBank';
import { pairedDiamondArrays } from './diamondArrays';
import { pairedDorsalGun } from './dorsalGun';
import { pairedDorsalLaser } from './dorsalLaser';
import { drumRecess } from './drumRecess';
import { pairedFlankBattery } from './flankBattery';
import { confirmedFlankTriples } from './flankTriples';
import { pairedForearmLaser } from './forearmLaser';
import { pairedGaussSleeve } from './gaussSleeve';
import { pairedHangingBarrel } from './hangingBarrel';
import { pairedHeadLaser } from './headLaser';
import { inboardFit, inboardLenses } from './inboardLenses';
import { pairedInsetArrays } from './insetArrays';
import { pairedInsetRacks } from './insetRacks';
import { confirmedJumpLaser } from './jumpLaser';
import { pairedLaunchBays } from './launchBays';
import { clearLauncherLip, lipHeight } from './launcherClearance';
import { pairedLegLaunchers } from './legLaunchers';
import { pairedCannonArms } from './lightCannons';
import { pairedMaskedRack } from './maskedRack';
import { pairedNestedRacks } from './nestedRack';
import { pairedOffsetCockpit } from './offsetCockpit';
import { pairedArmCores } from './pairedArmCores';
import { pairedArmFit, pairedBracedPpc } from './pairedArmFit';
import { pairedJacket } from './pairedJacket';
import { confirmedPitchedBanks } from './pitchedBanks';
import { pairedPitchedSleeve } from './pitchedSleeve';
import { pairedPlasmaRifle } from './plasmaRifle';
import { pairedBoardSocket } from './pods';
import { pairedQuadArrays } from './quadArrays';
import { pairedQuadBattery } from './quadBattery';
import { confirmedQuadGaussBank } from './quadGaussBank';
import { confirmTurretAxis, pairedHullBarrel } from './quadHullBarrel';
import { pairedQuadRoof } from './quadRoof';
import { pairedRecessedArms } from './recessedArms';
import { pairedRemovals } from './registration';
import { pairedRolledArmPorts } from './rolledArmPorts';
import { pairedRoofBattery } from './roofBattery';
import { pairedRoofLens } from './roofLens';
import { pairedRoofPairs } from './roofPairs';
import { clearRoofRow } from './roofRackClearance';
import { withScorpionReceiver } from './scorpionReceiver';
import { pairedShinDisc } from './shinDisc';
import { pairedShoulderWeapons } from './shoulderWeapons';
import { pairedSlopedBanks } from './slopedBanks';
import { splitArmPreview } from './splitArm';
import { pairedSplitBattery } from './splitBattery';
import { pairedSplitSlug } from './splitSlug';
import { pairedStackedGuns } from './stackedGuns';
import { pairedStaggeredTorso } from './staggeredTorso';
import { pairedSteppedForearm } from './steppedForearm';
import { pairedStockProfiles } from './stockProfiles';
import { pairedStockShells } from './stockShellPairs';
import { stripGalleryWeapons } from './strip';
import { torsoBattery } from './torsoBattery';
import { pairedTowerRack } from './towerRack';
import { pairedTripodRacks } from './tripodRacks';
import { pairedTurnedBays } from './turnedBays';
import { pairedTurretInserts } from './turretInserts';
import { pairedTwinPlates } from './twinPlates';
import { pairedVerticalArms } from './verticalArm';
import { pairedVictor } from './victorArmFit';
import { pairedVictorGauss } from './victorGauss';
import { pairedWristMachineGuns } from './wristMachineGuns';
import { pairedWristOptics } from './wristOptics';
import { pairedWristRacks } from './wristRacks';

/**
 * Simplification rounds off the Shadow Hawk's two-tube cheek insert. The
 * detached box stays the same size. Use its full rim only if both bores
 * still line up in body coordinates, even when read in opposite order.
 */
function sameCheekInsert(board: IRemoval, studio: IRemoval): boolean {
  const low = board.face,
    high = studio.face;
  if (
    studio.location !== MechLocation.HEAD ||
    studio.rear ||
    studio.kind !== 'shell' ||
    board.kind !== 'shell' ||
    studio.openings !== 2 ||
    low?.wells?.length !== 2 ||
    high?.wells?.length !== 2 ||
    studio.width !== board.width ||
    studio.height !== board.height ||
    studio.center.some((v, i) => v !== board.center[i]) ||
    low.frame.forward.some((v, i) => v !== high.frame.forward[i])
  )
    return false;
  return high.wells.every(({ x, z, radius }) => {
    const at = applyFrame(high.frame, [x, 0, z]);
    return low.wells!.some((w) => {
      const other = applyFrame(low.frame, [w.x, 0, w.z]);
      return (
        Math.abs(w.radius - radius) < radius / 4 &&
        Math.hypot(...at.map((v, i) => v - other[i])) < radius / 10
      );
    });
  });
}

type Status = ReturnType<typeof rosterStatus>;

interface IPrintInput {
  readonly stockId?: string;
  readonly studio: IStripResult['surfaces'];
  readonly board: IStripResult['surfaces'];
  readonly geometry: IGalleryGeometry;
  readonly identified: boolean;
  readonly roster: IGalleryRoster;
  readonly status: Status;
  readonly variants: readonly Status['weapons'][];
}

export interface IPairedPrint {
  readonly studio: Parameters<typeof measureLevel>[2];
  readonly board: Parameters<typeof measureLevel>[2];
  /** Visual arm assignment on a verified split. Canonical rows stay intact. */
  readonly previewRoster?: IGalleryRoster;
}

/** A split changes the visual roster before stripping. The hull, dorsal
 * and nested assemblies can also supply a shared axis or an entire cut plan.
 * Keep those measurements tied to the surfaces from which they came. */
function stripPrint({
  stockId,
  studio,
  board,
  geometry,
  identified,
  roster,
  status,
}: IPrintInput) {
  const strip = (surfaces: IStripResult['surfaces']): IStripResult =>
    identified && status.unarmed
      ? { surfaces, removals: [], warnings: [] }
      : stripGalleryWeapons(surfaces, geometry, roster.loadout);
  const split = identified
    ? splitArmPreview(studio, board, geometry, roster)
    : pairedSplitSlug(studio, board, geometry, roster);
  const originalHigh = split?.high ?? strip(studio);
  const originalLow = split?.low ?? strip(board);
  const hull = identified
    ? pairedHullBarrel(originalHigh, originalLow, geometry, status)
    : undefined;
  const plan =
    identified && !split && !hull
      ? (pairedDorsalGun(originalHigh, originalLow, geometry, status) ??
        pairedArmLiners(
          originalHigh,
          originalLow,
          geometry,
          status,
          board,
          roster.loadout,
        ) ??
        pairedChinRack(originalHigh, originalLow, geometry, status) ??
        pairedInsetRacks(originalHigh, originalLow, geometry, status) ??
        pairedChestShafts(originalHigh, originalLow, geometry, status) ??
        withScorpionReceiver(
          stockId,
          pairedQuadRoof(originalHigh, originalLow, geometry, status),
        ) ??
        pairedQuadBattery(studio, board, geometry, roster) ??
        pairedQuadArrays(studio, board, geometry, roster) ??
        pairedStaggeredTorso(originalHigh, originalLow, geometry, status))
      : undefined;
  const nested =
    identified && !split && !hull && !plan
      ? pairedNestedRacks(
          studio,
          board,
          originalHigh,
          originalLow,
          geometry,
          roster,
          status,
        )
      : undefined;
  const assembly =
    identified && !split && !hull && !plan && !nested
      ? (pairedTripodRacks(
          originalHigh,
          originalLow,
          geometry,
          status,
          studio,
          board,
        ) ??
        pairedMaskedRack(originalHigh, originalLow, geometry, status, studio) ??
        pairedHangingBarrel(originalHigh, originalLow, geometry, status) ??
        pairedTowerRack(originalHigh, originalLow, geometry, status) ??
        pairedTwinPlates(originalHigh, originalLow, geometry, status) ??
        pairedRoofPairs(originalHigh, originalLow, geometry, status))
      : undefined;
  const roof = !identified
    ? pairedRoofBattery(originalHigh, originalLow, geometry, status)
    : undefined;
  const bank =
    !identified && !roof
      ? pairedSlopedBanks(originalHigh, originalLow, geometry, status)
      : undefined;
  const archer =
    bank && stockId === 'archer-arc-2r'
      ? pairedArcherArmLasers(bank, geometry, status)
      : undefined;
  const turned =
    !identified && !roof && !bank && !split
      ? pairedTurnedBays(
          studio,
          board,
          originalHigh,
          originalLow,
          geometry,
          status,
        )
      : undefined;
  const base = hull ??
    plan ??
    nested ??
    assembly ??
    roof ??
    bank ??
    turned ??
    inboardLenses(originalHigh, originalLow) ?? {
      high: originalHigh,
      low: originalLow,
    };
  // An arm correction may accompany a measured shoulder rack. It must use
  // that stripped pair and preserve its other removals and warnings.
  const single =
    (identified ? pairedRolledArmPorts(base, geometry, status) : undefined) ??
    (identified ? pairedPlasmaRifle(base, geometry, status) : undefined) ??
    (identified ? pairedArmCores(base, geometry, status) : undefined) ??
    pairedArmCannon(base, board, geometry, status) ??
    (identified ? pairedClintOutlets(base, geometry, status) : undefined) ??
    pairedVerticalArms(base.high, base.low, geometry, status) ??
    pairedForearmLaser(base.high, base.low, geometry, status) ??
    archer ??
    (!identified ? pairedSteppedForearm(base, geometry, status) : undefined) ??
    pairedRecessedArms(base.high, base.low, geometry, status);
  const clusters = single
    ? undefined
    : pairedArmClusters(base, {
        studio,
        board,
        geometry,
        roster,
        status,
        identified,
      });
  const arms =
    single ??
    clusters ??
    (!identified
      ? pairedArmBatteries(studio, board, base, status)
      : undefined) ??
    base;
  const shoulders =
    pairedShoulderWeapons(arms.high, arms.low, geometry, status) ?? arms;
  const legs =
    (identified && !status.issues
      ? pairedShinDisc(shoulders.high, shoulders.low, stockId, roster)
      : undefined) ??
    pairedLegLaunchers(shoulders.high, shoulders.low, geometry, status) ??
    shoulders;
  const head =
    identified && !status.issues && !split
      ? pairedHeadLaser(legs, roster.loadout)
      : undefined;
  return {
    stripped: head ?? legs,
    hull,
    plan:
      plan ??
      nested ??
      roof ??
      turned ??
      (single === archer ? archer : undefined),
    axes: nested?.axes ?? roof?.axes ?? turned?.axes,
    clusterAxes: clusters?.boardAxes ?? split?.boardAxes,
    splitFaces: split?.confirmed ?? turned?.faces,
    previewRoster: split?.roster,
  };
}

/** The replacement plate or barrel has to register on both stripped meshes.
 * Retain each level's raw measurements separately for diagnostics. */
export function pairPrint(input: IPrintInput): IPairedPrint {
  const { studio, board, geometry, identified, status, variants } = input;
  const {
    stripped: base,
    hull,
    plan,
    axes,
    clusterAxes,
    splitFaces,
    previewRoster,
  } = stripPrint(input);
  const victor = pairedVictor(input, base.high, base.low);
  if (victor) return victor;
  const inserts = identified
    ? pairedInsetArrays(base.high, base.low, geometry, status)
    : undefined;
  const sleeve = inserts
    ? pairedGaussSleeve(inserts.high, inserts.low, geometry, status)
    : undefined;
  const wrist =
    inserts && !sleeve
      ? pairedWristOptics(inserts.high, inserts.low, geometry, status)
      : undefined;
  const ams = wrist && pairedChestAms(wrist, status);
  const chest =
    identified && !inserts
      ? pairedChestPairs(studio, board, base, geometry, status)
      : undefined;
  const initialStrip = identified
    ? (sleeve ?? ams ?? wrist ?? inserts ?? chest ?? base)
    : (pairedChestLasers(base, geometry, status) ??
      (!status.issues && !previewRoster
        ? pairedBladePrint(base, geometry, input.roster.loadout)
        : undefined) ??
      base);
  const wristGuns =
    !identified && !plan && !previewRoster
      ? pairedWristMachineGuns(initialStrip, geometry, status)
      : undefined;
  const stripped = wristGuns ?? initialStrip;
  const cutPlan = wristGuns ?? plan;
  const torso = identified
    ? (torsoBattery(stripped, studio, board, geometry, status) ??
      pairedDiamondArrays(stripped, studio, board, geometry, status))
    : undefined;
  const battery = torso && pairedRoofLens(torso, status);
  const carriers =
    identified && !battery
      ? (pairedWristRacks(
          stripped.high,
          stripped.low,
          studio,
          board,
          geometry,
          status,
        ) ??
        pairedCarrierRacks(
          stripped.high,
          stripped.low,
          board,
          geometry,
          status,
        ) ??
        (!stripped.high.removals.length && !stripped.low.removals.length
          ? pairedLaunchBays(studio, board, geometry, status)
          : undefined))
      : undefined;
  const rows =
    identified && !battery && !carriers
      ? pairedChestRows(studio, board, stripped, geometry, status)
      : undefined;
  const diagonal =
    identified && !battery && !carriers && !rows
      ? pairedDiagonalBank(stripped.high, stripped.low, geometry, status)
      : undefined;
  const arms =
    identified && !battery && !carriers
      ? pairedSplitBattery(
          studio,
          board,
          diagonal ?? rows ?? stripped,
          geometry,
          status,
        )
      : undefined;
  const belt =
    identified && !battery && !carriers && !arms && !diagonal && !rows
      ? pairedBeltGuns(studio, board, stripped, geometry, status)
      : undefined;
  const pitched =
    identified && !battery && !carriers && !arms && !diagonal && !rows && !belt
      ? pairedPitchedSleeve(studio, board, stripped, geometry, status)
      : undefined;
  const fitted =
    carriers ??
    battery ??
    arms ??
    diagonal ??
    rows ??
    belt ??
    pitched ??
    (identified ? pairedDorsalLaser(stripped, geometry, status) : undefined) ??
    stripped;
  const profiles =
    (identified && !carriers
      ? pairedStockProfiles(input, fitted)
      : undefined) ?? fitted;
  const pairs =
    carriers?.pairs ??
    pairedRemovals(profiles.high.removals, profiles.low.removals);
  const shells =
    identified && !carriers
      ? pairedStockShells(input, pairs, profiles)
      : undefined;
  const { high, low } = shells ?? profiles;
  const cannons = identified
    ? pairedCannonArms(studio, board, pairs, geometry, status)
    : undefined;
  const gauss = identified
    ? confirmedQuadGaussBank(studio, board, pairs, geometry, status)
    : undefined;
  const turret = !identified
    ? pairedTurretInserts(studio, board, stripped, geometry, status)
    : undefined;
  const measuredFaces =
    carriers?.pairs ??
    rows?.faces ??
    splitFaces ??
    confirmedFlankTriples(board, pairs) ??
    confirmedChestBanks(studio, board, pairs) ??
    confirmedPitchedBanks(studio, board, pairs);
  const stacked =
    identified && !battery
      ? pairedStackedGuns(studio, board, pairs, geometry, status)
      : undefined;
  const flank = !identified
    ? pairedFlankBattery(board, pairs, geometry, status)
    : undefined;
  const measuredPairs = Array.from(pairs, ([boardRoot, studioRoot]) => {
    const preview = flank?.get(boardRoot);
    if (preview) return preview;
    const column =
      shells?.fitted.get(boardRoot) ??
      battery?.fitted.get(boardRoot) ??
      stacked?.get(boardRoot);
    if (column) return column;
    if (
      inserts?.confirmed.has(boardRoot) ||
      measuredFaces?.has(boardRoot) ||
      (input.stockId === 'shadow-hawk-shd-2h' &&
        sameCheekInsert(boardRoot, studioRoot))
    ) {
      const roof = clearRoofRow(
        studioRoot,
        boardRoot,
        high.surfaces,
        low.surfaces,
        status.weapons,
      );
      if (roof) return roof;
      return {
        studio: studioRoot,
        board: { ...boardRoot, face: studioRoot.face },
      };
    }
    const cover = pairedCappedRack(boardRoot, studioRoot);
    if (cover) return cover;
    const cannon = cannons?.get(boardRoot);
    if (cannon) return cannon;
    const clustered =
      sleeve?.boardAxes.get(boardRoot) ??
      chest?.boardAxes.get(boardRoot) ??
      clusterAxes?.get(boardRoot);
    if (clustered)
      return {
        studio: studioRoot,
        board: {
          ...boardRoot,
          axis: clustered,
          ...(studioRoot.maxPlugScale !== undefined
            ? { maxPlugScale: studioRoot.maxPlugScale }
            : {}),
        },
      };
    const braced = pairedBracedPpc(
      boardRoot,
      studioRoot,
      pairs,
      status.weapons,
    );
    if (braced) return braced;
    const lens = inboardFit(boardRoot, studioRoot);
    if (lens) return lens;
    const {
      axis: measured,
      boardAxis,
      envelope,
      sharedMuzzle,
    } = pairedArmFit(boardRoot, studioRoot, pairs, status.weapons, variants);
    const jacket = envelope && pairedJacket(input, boardRoot, studioRoot);
    if (jacket)
      return { studio: studioRoot, board: { ...boardRoot, axis: jacket } };
    const axis =
      measured ??
      turret?.get(boardRoot) ??
      gauss?.get(boardRoot) ??
      belt?.axes.get(boardRoot) ??
      pitched?.axes.get(boardRoot) ??
      axes?.get(boardRoot) ??
      (hull && !envelope
        ? confirmTurretAxis(boardRoot, studioRoot, pairs, board, low.surfaces)
        : undefined) ??
      (!identified &&
      !envelope &&
      high.removals.length === 1 &&
      low.removals.length === 1
        ? confirmedJumpLaser(board, boardRoot, studioRoot, geometry, status)
        : undefined);
    return {
      studio: { ...studioRoot, axis, envelope, sharedMuzzle },
      board: {
        ...pairedBoardSocket(boardRoot, studioRoot),
        axis: boardAxis ?? axis,
        envelope,
        sharedMuzzle,
      },
    };
  });
  const paired = measuredPairs.map((pair) => {
    const clear = clearLauncherLip(pair, high.surfaces, low.surfaces);
    return (
      drumRecess(clear, (face) => {
        const a = lipHeight(face, high.surfaces, -clear.studio.reach!);
        const b = lipHeight(face, low.surfaces, -clear.board.reach!);
        return a && b ? Math.max(a.peak, b.peak) : undefined;
      }) ?? clear
    );
  });
  const strippedBoard =
    cutPlan?.board || !identified
      ? low
      : relieveBoardSockets(paired, high, low, status.weapons);
  const result: IPairedPrint = {
    previewRoster,
    studio: {
      original: studio,
      strip: high,
      cutPlan: cutPlan?.studio,
      hullAxis: hull?.axis,
      paired: paired.map((p) => p.studio),
    },
    board: {
      original: board,
      strip: strippedBoard,
      ...(strippedBoard !== low ? { socketSource: low.surfaces } : {}),
      cutPlan:
        strippedBoard === low
          ? cutPlan?.board
          : galleryCutPlan(low.surfaces, geometry),
      hullAxis: hull?.axis,
      paired: paired.map((p) => p.board),
    },
  };
  return wristGuns
    ? pairedOffsetCockpit(result)
    : pairedVictorGauss(input, pairedChestCollars(input, result));
}
