/**
 * The Archer's cockpit is sunk into the front of its torso, so a rear head gun
 * has no head surface behind it. Seat its back in the aft face of the
 * raised center spine, between the two launcher housings.
 * The seat stays owned by the head, so it leaves with the head, and with the
 * center torso above it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatFit, Loadout } from './refine';
import type { ISupportVerifier } from './refineSupport';
import type { ISeatSample } from './seatProjection';

import { seatHardware } from '../meshMemory';
import { mentions, movableSeats, noNewIssues, trySeat } from './refine';
import { galleryFacings } from './seats';

/** How far the breech is let into the armor, in model units. */
const SINK = 0.15;

/** The guns the ARC-6S and ARC-7S carry aft. One gun per connection point, so
 * the seat is measured for one of them. */
const STOCK_REAR: readonly ModuleStyle[] = ['laser.er.s1', 'pulse.s1'];

/** The box of either table-size gun about an aft-facing seat origin, at both
 * detail levels, in model units. Allow for the taller gun above the bore. */
function rearGunBox(seat: ISeatHardpoint, scale: number, sizing: IGunSizing) {
  const probe: ISeatHardpoint = {
    ...seat,
    anchor: {
      ...seat.anchor,
      rest: { origin: [0, 0, 0], forward: [0, -1, 0], up: [0, 0, 1], scale },
    },
  };
  const boxes = LEVELS.flatMap((level) =>
    STOCK_REAR.map((style) =>
      groupBounds(
        seatHardware(probe, [style], level, sizing).weapons[0],
        seat.group,
      ),
    ),
  );
  return {
    halfWidth: Math.max(...boxes.map(({ lo, hi }) => Math.max(-lo[0], hi[0]))),
    top: Math.max(...boxes.map(({ hi }) => hi[2])),
  };
}

export function fitArcherHeadRearSeat(
  fit: ISeatFit,
  rows: readonly Loadout[],
  rearLocations: readonly L[] | undefined,
  sizing: IGunSizing,
  verifier: ISupportVerifier,
  samples: (seat: ISeatHardpoint, fine?: boolean) => readonly ISeatSample[],
): ISeatFit {
  const { table } = fit;
  if (table.chassisId !== 'archer-primitive') return fit;
  // Ask the recorded rear mounts, so that a table which lost the wanted seat
  // does not pass as one that never needed it.
  if (!galleryFacings(L.HEAD, rearLocations).includes(true)) return fit;
  const seat = movableSeats(table).find((s) => s.id === 'hd-rear');
  const front = table.hardpoints.find((s) => s.id === 'hd-front');
  if (!seat || !front) throw Error('Archer rear head seat: seats missing');
  const { scale } = front.anchor.rest;
  const gun = rearGunBox(seat, scale, sizing);
  // On the aft projection the deck steps in below the crown. Placing
  // the gun on top instead leaves both upper corners of its back in air.
  const spine = samples(
    {
      ...seat,
      location: L.CENTER_TORSO,
      anchor: {
        ...seat.anchor,
        rest: { ...seat.anchor.rest, forward: [0, -1, 0], up: [0, 0, 1] },
      },
    },
    true,
  ).filter((p) => Math.abs(p.at[0]) <= gun.halfWidth);
  if (spine.length) {
    const z = Math.max(...spine.map((p) => p.at[2])) - gun.top - SINK;
    const distance = ({ at }: ISeatSample) => Math.hypot(at[0], at[2] - z);
    const center = spine.reduce((best, p) =>
      distance(p) < distance(best) ? p : best,
    );
    const y = center.at[1] + SINK;
    const replacement: ISeatHardpoint = {
      ...seat,
      anchor: {
        ...seat.anchor,
        rest: { origin: [0, y, z], forward: [0, -1, 0], up: [0, 0, 1], scale },
      },
    };
    const trial = trySeat(fit, rows, verifier.checkLoadout, seat, replacement);
    if (
      trial &&
      !trial.issues.some((row) => mentions(row, seat.id)) &&
      noNewIssues(
        verifier.checkSections(table),
        verifier.checkSections(trial.table),
      )
    )
      return trial;
  }
  // The general checks accept the old cheek seat, so do not fall back to it.
  throw Error('Archer rear head seat: no clear spot on the deck');
}
