/**
 * Per-weapon stock evidence at the same pose and detail level as the sheet.
 * No measurement in this report changes selection, placement or approval.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import {
  fittedBarrelSize,
  isBellNozzle,
} from '@/components/gameplay/miniatureAssets/fitBarrel';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons/styles';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  type FrameVec3,
  rotateDirection,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IHeldTool } from './heldTool';
import type { IStockAlignment, ISwapAlignment } from './review';
import type { IArtistStock } from './stockPieces';
import type { IRemoval } from './types';

import { matchesBarrelFrame } from './barrels';
import {
  collarMatches,
  collarStyleMatches,
  differentSize,
  type detailComparison,
} from './registration';
import { HEEL_INSET } from './seats';

interface IAlignmentInput {
  readonly level: MountLevel;
  readonly seats: readonly ISeatHardpoint[];
  readonly placements: readonly ICustomWeaponPlacement[];
  readonly loadout: readonly IMiniatureMount[];
  readonly paired: readonly IRemoval[];
  readonly artistStock?: IArtistStock;
  readonly heldTool?: IHeldTool;
  readonly secondTool?: IHeldTool;
  readonly details: Readonly<ReturnType<typeof detailComparison>>;
  readonly locate?: (
    weapon: readonly IMiniatureSurface[],
  ) => IStockAlignment['focus'];
}

const degrees = (y: number, x: number) => (Math.atan2(y, x) * 180) / Math.PI;

function directionAngles([x, y, z]: FrameVec3, rear: boolean) {
  const run = Math.hypot(x, y);
  return {
    yaw: run ? degrees(x, rear ? -y : y) : null,
    pitch: degrees(z, run),
  };
}

/** Yaw follows seatProjection's front/rear convention. The right and up
 * vectors' vertical components are sin(roll) and cos(roll), both multiplied
 * by cos(pitch). A vertical bore has no independent yaw or roll. */
function angles(frame: IFrame, rear = false) {
  const [right, forward, up] = rotation(frame);
  const direction = directionAngles(forward, rear);
  return {
    ...direction,
    roll: direction.yaw !== null ? degrees(right[2], up[2]) : null,
  };
}

/** The measured plate can carry oblique holes. Use its local drill vector,
 * independent of the contact origin, housing pitch and physical scale. */
function drillAngles(seat: ISeatHardpoint) {
  const slope = seat.podFace?.profile?.boreSlope;
  if (!slope || !seat.emptyCover) return;
  const axis = rotateDirection(seat.anchor.rest, [slope[0], 1, slope[1]]);
  const { yaw, pitch } = directionAngles(
    axis,
    seat.facing === HardpointFacing.REAR,
  );
  return {
    yaw: yaw !== null && Math.abs(yaw) < 1e-9 ? 0 : yaw,
    pitch: Math.abs(pitch) < 1e-9 ? 0 : pitch,
  };
}

/** A wrist rail belongs to the forearm even if the adjacent hand is lost. */
export function projectToolFrame(
  owner: S,
  grip: IFrame,
): ReturnType<typeof angles> & { seat: S; source: string } {
  const rail = owner === S.LEFT_FOREARM || owner === S.RIGHT_FOREARM;
  return {
    seat: owner,
    source: rail ? 'Measured wrist rail' : 'Measured grip',
    ...angles(grip),
  };
}

export function projectToolSize(
  held: IHeldTool,
): ReturnType<typeof weaponExtent> {
  return weaponExtent(held.tool, held.grip, 0);
}

/** Project the final, indexed weapon vertices onto the seat's unit axes
 * about the armor contact. A scaled inverse would lose the physical scale. */
function weaponExtent(
  mesh: readonly IMiniatureSurface[],
  frame: IFrame,
  inset = HEEL_INSET,
) {
  const contact = new Vector3(...applyFrame(frame, [0, inset, 0]));
  const [right, forward, up] = rotation(frame).map(
    (axis) => new Vector3(...axis),
  );
  const p = new Vector3();
  let left = Infinity,
    rightEdge = -Infinity,
    bottom = Infinity,
    top = -Infinity,
    depth = -Infinity;
  for (const { positions, indices } of mesh) {
    for (const index of indices) {
      p.fromArray(positions, index * 3).sub(contact);
      const x = p.dot(right),
        z = p.dot(up);
      left = Math.min(left, x);
      rightEdge = Math.max(rightEdge, x);
      bottom = Math.min(bottom, z);
      top = Math.max(top, z);
      depth = Math.max(depth, p.dot(forward));
    }
  }
  const width = rightEdge - left,
    height = top - bottom;
  if ([width, height, depth].every(Number.isFinite))
    return { width, height, depth };
}

/** Measure the recovered piece in the same seat frame used on the review sheet. */
export function projectStockSeat(
  seat: Pick<ISeatHardpoint, 'anchor' | 'facing'>,
  mesh: readonly IMiniatureSurface[],
): {
  orientation: ReturnType<typeof angles>;
  extent: ReturnType<typeof weaponExtent>;
} {
  return {
    orientation: angles(seat.anchor.rest, seat.facing === HardpointFacing.REAR),
    extent: weaponExtent(mesh, seat.anchor.rest),
  };
}

function detailIssue(detail: IAlignmentInput['details'][number] | undefined) {
  if (!detail?.issue) return;
  if (!('shift' in detail)) return 'Seat missing at the other detail level';
  const checks = [];
  if (detail.directionChanged) checks.push('rotation');
  if (detail.sizeChanged) checks.push('scale and depth');
  return (
    'Check ' +
    (checks.join(', ') || 'socket position') +
    ' between detail levels'
  );
}

const noExtent = { width: null, height: null, depth: null };

function axisSource(seat: ISeatHardpoint) {
  if (seat.podFace?.profile?.wells?.length)
    return { source: 'Measured launcher', measured: true };
  if (!seat.barrelFit) return { source: 'Fitted seat', measured: false };
  return seat.barrelFit.estimated
    ? { source: 'Barrel envelope', measured: false }
    : { source: 'Measured barrel', measured: true };
}

type DisplayedFit = Pick<
  IAlignmentInput,
  'level' | 'seats' | 'placements' | 'loadout' | 'locate'
>;

/** Measure the assembled group together so a shared seat reports the
 * reduced weapons and each child uses its own final position. */
function* fittedSeats(input: DisplayedFit, artist?: IArtistStock) {
  for (const seat of input.seats) {
    const occupants = input.placements.filter((p) => p.hardpointId === seat.id);
    if (!occupants.length) continue;
    const { weapons, slotFrames } = (artist?.hardware ?? seatHardware)(
      seat,
      occupants.map((p) => p.style),
      input.level,
    );
    const project = (i: number) => {
      const frame = slotFrames?.[i];
      const mesh = weapons[i] ?? [];
      const { orientation, extent } = projectStockSeat(
        frame ? { ...seat, anchor: { ...seat.anchor, rest: frame } } : seat,
        mesh,
      );
      const bore =
        !frame && occupants.length === 1 && isLauncherStyle(occupants[i].style)
          ? drillAngles(seat)
          : undefined;
      return {
        orientation,
        extent,
        bore,
        focus: extent && input.locate?.(mesh),
      };
    };
    yield { seat, occupants, project };
  }
}

/** A swap uses the replacement library even when the stock display retains
 * an artist piece. Its dimensions never count toward stock registration. */
export function swapAlignment(
  input: DisplayedFit,
  lost: readonly string[],
): ISwapAlignment[] {
  const results: ISwapAlignment[] = [];
  const named = new Map(input.loadout.map((m) => [m.instanceId, m.name]));
  for (const { seat, occupants, project } of fittedSeats(input)) {
    for (const [i, { instanceId, style, section }] of occupants.entries()) {
      const { orientation, extent, bore, focus } = project(i);
      results.push({
        level: input.level,
        instanceId,
        seat: seat.id,
        section,
        style: named.get(instanceId) ?? style,
        lost: lost.includes(instanceId),
        ...orientation,
        ...(extent ?? noExtent),
        ...(bore ? { bore } : {}),
        ...(focus ? { focus } : {}),
        ...(!extent ? { issue: 'Missing weapon geometry' } : {}),
      });
    }
  }
  return results;
}

export function stockAlignment(input: IAlignmentInput): IStockAlignment[] {
  const { level, seats, paired, placements, loadout, details } = input;
  const matches = collarMatches(paired, seats, placements);
  const named = new Map(loadout.map((m) => [m.instanceId, m]));
  const results: IStockAlignment[] = [];
  for (const { seat, occupants, project } of fittedSeats(
    input,
    input.artistStock,
  )) {
    const root = matches.get(seat);
    const twin = root?.envelope?.twin;
    const retained = twin && matchesBarrelFrame(seat, twin);
    const { source, measured } = retained
      ? { source: 'Twin mortar frame', measured: true }
      : axisSource(seat);
    const nearby = paired.filter(
      (r) =>
        r.location === seat.location &&
        r.rear === (seat.facing === HardpointFacing.REAR),
    );
    const changed = detailIssue(details.find((d) => d.id === seat.id));
    for (const [i, placement] of occupants.entries()) {
      const { instanceId, style } = placement;
      const piece = input.artistStock?.pieces.find(
        (p) =>
          p.instanceId === instanceId &&
          p.hardpointId === seat.id &&
          p.style === style &&
          p.level === level,
      );
      const mount = named.get(instanceId);
      const known = mount && weaponModuleStyle(mount) === style;
      const { orientation, extent, bore, focus } = project(i);
      const flags: string[] = [];
      if (!extent) flags.push('Missing weapon geometry');
      if (orientation.yaw === null)
        flags.push('Vertical bore has undefined yaw and roll');
      if (!measured && !piece?.mouths && !piece?.closedPod)
        flags.push('Original axis unmeasured');
      if (root?.sleeveWells)
        flags.push(
          piece
            ? `Preserved ${piece.openings} artist openings on one stock weapon`
            : `Check replacement against the ${root.sleeveWells} artist openings`,
        );
      if (piece?.casingCuts)
        flags.push('Trimmed overlapping casing between adjacent sleeves');
      if (root?.roofRowLift !== undefined)
        flags.push(
          'Lower launcher row raised ' +
            root.roofRowLift.toFixed(3) +
            ' model units above the printed position to clear the visor',
        );
      if (root?.coverShift !== undefined)
        flags.push(
          'Recessed laser seated on board armor ' +
            root.coverShift.toFixed(3) +
            ' model units along the studio bore',
        );
      if (twin) {
        if (!retained) flags.push('Twin mortar frame shifted');
        if (parseStyle(style).variant === 'mortar') {
          const openings = launcherOpenings(style);
          if (piece && retained)
            flags.push(
              `Preserved ${piece.openings} artist tubes for mortar rating ${openings}`,
            );
          else if (openings !== twin.mouths.length)
            flags.push(
              `Mortar face mismatch with ${twin.mouths.length} artist openings and ${openings} replacement openings`,
            );
        } else
          flags.push(
            'Check replacement against the two artist mortar openings',
          );
      }
      if (root?.face?.projected)
        flags.push('Stepped wells projected onto the main launcher face');
      if (root?.launcherLift)
        flags.push(
          'Launcher extended ' +
            root.launcherLift.toFixed(5) +
            ' model units to clear the retained lip',
        );
      if (root?.cappedRack && root.face)
        flags.push('Shallow replacement on the raised edge of a capped panel');
      const barrel = seat.barrelFit;
      if (
        barrel &&
        occupants.length === 1 &&
        !isLauncherStyle(style) &&
        !piece
      ) {
        const fitted = fittedBarrelSize(barrel, style);
        if (extent && isBellNozzle(style)) {
          // The nominal mount describes the socket. A bell keeps its
          // proportions and can project beyond a shallow socket.
          const scale = seat.anchor.rest.scale;
          const depth = (fitted.front - HEEL_INSET) * scale;
          if (
            differentSize(extent.width, fitted.width * scale) ||
            differentSize(extent.height, fitted.height * scale)
          )
            flags.push(
              'Compare nozzle width and height with the original housing',
            );
          const extra = extent.depth - depth;
          if (Math.abs(extra) > 0.001)
            flags.push(
              'Nozzle ' +
                (extra > 0 ? 'extends ' : 'falls short by ') +
                Math.abs(extra).toFixed(3) +
                ' model units' +
                (extra > 0 ? ' beyond the fitted face' : ''),
            );
        }
        if (fitted.front > barrel.front) {
          const shift = (fitted.front - barrel.front) * seat.anchor.rest.scale;
          flags.push(
            'Extended ' +
              shift.toFixed(3) +
              ' model units to clear the housing lip',
          );
        }
        if (fitted.width < barrel.width)
          flags.push(
            'Housing narrowed to ' +
              ((fitted.width / barrel.width) * 100).toFixed(1) +
              '% for clearance',
          );
      }
      if (!root && (nearby.length || measured))
        flags.push('No matching socket');
      if (measured && occupants.length > 1)
        flags.push('Check shared socket placement');
      const compatible = root
        ? collarStyleMatches(root, style)
        : !nearby.length || nearby.some((r) => collarStyleMatches(r, style));
      if (!known || !compatible) flags.push('Weapon style mismatch');
      if (changed) flags.push(changed);
      results.push({
        level,
        instanceId,
        seat: seat.id,
        style: known ? mount.name : style,
        source: piece?.closedPod
          ? 'Measured pod'
          : piece?.mouths && isLauncherStyle(style)
            ? 'Measured launcher'
            : barrel?.estimated && !nearby.length
              ? 'Estimated barrel size'
              : source,
        ...orientation,
        ...(!piece && bore ? { bore } : {}),
        ...(extent ?? noExtent),
        ...(focus ? { focus } : {}),
        ...(flags.length ? { issue: flags.join('. ') } : {}),
      });
    }
  }
  for (const held of [input.heldTool, input.secondTool]) {
    if (!held) continue;
    const { instanceId, owner, tool, grip, adjustment } = held;
    const focus = input.locate?.(tool);
    results.push({
      level,
      instanceId,
      style: named.get(instanceId)?.name ?? held.equipmentId,
      ...projectToolFrame(owner, grip),
      ...(projectToolSize(held) ?? noExtent),
      ...(focus ? { focus } : {}),
      ...(adjustment
        ? {
            issue:
              'Rotated ' +
              ((adjustment * 180) / Math.PI).toFixed(2) +
              '° at the grip to clear a leg in the original pose',
          }
        : {}),
    });
  }
  const seen = new Set(results.map((m) => m.instanceId));
  for (const mount of loadout) {
    if (seen.has(mount.instanceId) || !weaponModuleStyle(mount)) continue;
    const placed = placements.find((p) => p.instanceId === mount.instanceId);
    results.push({
      level,
      instanceId: mount.instanceId,
      style: mount.name,
      seat: placed?.hardpointId ?? mount.location ?? 'Unknown',
      yaw: null,
      pitch: null,
      roll: null,
      ...noExtent,
      issue: placed ? 'Missing stock seat' : 'Missing stock placement',
    });
  }
  return results;
}
