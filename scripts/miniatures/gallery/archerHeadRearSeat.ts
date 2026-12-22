/**
 * The Archer's cockpit is sunk into the front of its torso, so a rear head gun
 * has no head surface behind it. Lay it on the center spine instead, at the
 * first spot behind the front head seat that every check accepts. A pair of
 * guns decides it: their shared plate needs the crown of the deck under it.
 * The seat stays owned by the head, so it leaves with the head, and with the
 * center torso above it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatFit, Loadout } from './refine';
import type { ISupportVerifier } from './refineSupport';
import type { ISeatSample } from './seatProjection';

import { mentions, movableSeats, noNewIssues, trySeat } from './refine';
import { seatContact } from './seats';

/** Half width and depth below the bore of a small laser module, in seat
 * units, and how far the breech is let into the armor, in model units. */
const HALF_WIDTH = 1.47;
const BELOW_BORE = 1.085;
const SINK = 0.15;
const STEP = 0.5;

/** Two rear head guns share the plug on a small cockpit. The all-location
 * probe carries only one, so ask for the pair here. */
const PAIR: Loadout = ['ER Small Laser', 'Small Pulse Laser'].map(
  (name, i) => ({
    location: L.HEAD,
    isRearMounted: true,
    name,
    equipmentId: name,
    instanceId: 'archer-head-rear-' + i,
  }),
);

export function fitArcherHeadRearSeat(
  fit: ISeatFit,
  rows: readonly Loadout[],
  verifier: ISupportVerifier,
  samples: (seat: ISeatHardpoint, fine?: boolean) => readonly ISeatSample[],
): ISeatFit {
  const { table } = fit;
  if (table.chassisId !== 'archer-primitive') return fit;
  // Ask the loadouts, so that a table which lost the wanted seat does not
  // pass as one that never needed it.
  const wanted = rows.some((row) =>
    row.some(
      (m) => m.location === L.HEAD && m.isRearMounted && !!weaponModuleStyle(m),
    ),
  );
  if (!wanted) return fit;
  const seat = movableSeats(table).find((s) => s.id === 'hd-rear');
  const front = table.hardpoints.find((s) => s.id === 'hd-front');
  if (!seat || !front) throw Error('Archer rear head seat: seats missing');
  const { scale } = front.anchor.rest;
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
        Math.abs(p.at[0]) <= HALF_WIDTH * scale &&
        p.at[1] <= y &&
        p.at[1] >= y - 2 * scale,
    );
    if (!under.length) continue;
    const deck = Math.max(...under.map((p) => p.at[2]));
    const z = Number((deck + BELOW_BORE * scale - SINK).toFixed(3));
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
      verifier.checkLoadout(PAIR, trial.table).length ||
      !noNewIssues(before, verifier.checkSections(trial.table))
    )
      continue;
    return trial;
  }
  // The general checks accept the old cheek seat, so do not fall back to it.
  throw Error('Archer rear head seat: no clear spot on the deck');
}
