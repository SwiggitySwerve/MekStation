/**
 * The Archer's cockpit is sunk into the front of its torso, so a rear head gun
 * has no head surface behind it. Lay it on the center spine instead, at the
 * first spot behind the front head seat that every check accepts.
 * The seat stays owned by the head, so it leaves with the head, and with the
 * center torso above it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatFit, Loadout } from './refine';
import type { ISupportVerifier } from './refineSupport';
import type { ISeatSample } from './seatProjection';

import { mentions, movableSeats, noNewIssues, trySeat } from './refine';
import { galleryFacings, seatContact } from './seats';

/** How far the breech is let into the armor, in model units. */
const SINK = 0.15;
const STEP = 0.5;

/** The primitive Archer is the 70 t body; its tonnage sets the gun's size. */
const SIZING = { tonnage: 70, chassisId: 'archer-primitive' };
/** The guns the ARC-6S and ARC-7S carry aft. One gun per connection point, so
 * the seat is measured for one of them. */
const STOCK_REAR: readonly ModuleStyle[] = ['laser.er.s1', 'pulse.s1'];

/** The box of either table-size gun about an aft-facing seat origin, at both
 * detail levels, in model units. The bottom is that of the shallower gun, so
 * that each of them reaches into the deck. */
function rearGunBox(seat: ISeatHardpoint, scale: number) {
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
        seatHardware(probe, [style], level, SIZING).weapons[0],
        seat.group,
      ),
    ),
  );
  return {
    halfWidth: Math.max(...boxes.map(({ lo, hi }) => Math.max(-lo[0], hi[0]))),
    fore: Math.max(...boxes.map(({ hi }) => hi[1])),
    aft: Math.min(...boxes.map(({ lo }) => lo[1])),
    bottom: Math.max(...boxes.map(({ lo }) => lo[2])),
  };
}

export function fitArcherHeadRearSeat(
  fit: ISeatFit,
  rows: readonly Loadout[],
  rearLocations: readonly L[] | undefined,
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
  const gun = rearGunBox(seat, scale);
  // Look straight down on both owners of the spine, on this level's own mesh.
  const top = [L.HEAD, L.CENTER_TORSO].flatMap((location) =>
    samples(
      {
        ...front,
        location,
        anchor: {
          ...front.anchor,
          rest: { ...front.anchor.rest, forward: [0, 0, 1], up: [0, 1, 0] },
        },
      },
      true,
    ),
  );
  const before = verifier.checkSections(table);
  const start = Math.round(seatContact(front)[1] / STEP) * STEP;
  for (let y = start; y > 0; y -= STEP) {
    const under = top.filter(
      (p) =>
        Math.abs(p.at[0]) <= gun.halfWidth &&
        p.at[1] <= y + gun.fore &&
        p.at[1] >= y + gun.aft,
    );
    if (!under.length) continue;
    const deck = Math.max(...under.map((p) => p.at[2]));
    const z = Number((deck - gun.bottom - SINK).toFixed(3));
    const replacement: ISeatHardpoint = {
      ...seat,
      anchor: {
        ...seat.anchor,
        rest: { origin: [0, y, z], forward: [0, -1, 0], up: [0, 0, 1], scale },
      },
    };
    const trial = trySeat(fit, rows, verifier.checkLoadout, seat, replacement);
    if (
      !trial ||
      trial.issues.some((row) => mentions(row, seat.id)) ||
      !noNewIssues(before, verifier.checkSections(trial.table))
    )
      continue;
    return trial;
  }
  // The general checks accept the old cheek seat, so do not fall back to it.
  throw Error('Archer rear head seat: no clear spot on the deck');
}
