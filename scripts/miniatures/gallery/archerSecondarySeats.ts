/**
 * The Archer's two sloping bays sit above matching strips of chest armor.
 * The left shoulder joint also offers a broad flat patch, much farther back.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { ISeatFit, Loadout } from './refine';
import type { ISupportVerifier } from './refineSupport';
import type { ISeatSample } from './seatProjection';

import { movableSeats, trySeat } from './refine';
import { makeSeat, seatContact } from './seats';

export function fitArcherSecondarySeat(
  fit: ISeatFit,
  rows: readonly Loadout[],
  verifier: ISupportVerifier,
  samples: (seat: ISeatHardpoint) => readonly ISeatSample[],
): ISeatFit {
  const { table } = fit;
  if (table.chassisId !== 'archer-primitive') return fit;
  const free = movableSeats(table);
  const left = free.find((s) => s.id === 'lt-front-2');
  const right = free.find((s) => s.id === 'rt-front-2');
  if (
    !left ||
    !right ||
    left.section !== S.LEFT_TORSO ||
    right.section !== S.RIGHT_TORSO ||
    left.anchor.rest.forward[1] !== 1 ||
    right.anchor.rest.forward[1] !== 1
  )
    return fit;
  const [x, y, z] = seatContact(right);
  const { scale, forward, up } = right.anchor.rest;
  // Use the inboard seat only when it lies under the two measured banks.
  // The armor depth and section owner must come from this level's own mesh.
  for (const [id, sign] of [
    ['lt-front', -1],
    ['rt-front', 1],
  ] as const) {
    const bank = table.hardpoints.find((s) => s.id === id);
    if (
      !bank ||
      bank.podFace?.profile?.wells?.length !== 20 ||
      bank.anchor.rest.forward[2] <= 0 ||
      Math.abs(seatContact(bank)[0] - sign * x) > scale ||
      seatContact(bank)[2] <= z
    )
      return fit;
  }
  const sample = samples(left).find(
    (p) =>
      p.section === left.section &&
      p.group === left.group &&
      p.incidence >= 0.75 &&
      Math.abs(p.at[0] + x) < 1e-5 &&
      Math.abs(p.at[2] - z) < 1e-5 &&
      Math.abs(p.at[1] - y) < scale * 0.1,
  );
  if (!sample) return fit;
  const replacement = makeSeat(
    { sample, scale, forward, up, score: 0 },
    left.id,
  );
  const trial = trySeat(fit, rows, verifier.checkLoadout, left, replacement);
  return trial && !verifier.checkSections(trial.table).length ? trial : fit;
}
