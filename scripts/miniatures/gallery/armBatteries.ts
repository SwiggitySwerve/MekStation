/**
 * Restore two independent arm sockets where a single partial strip would
 * force both stock weapons onto the same plug. Accept only a complete
 * bilateral measurement corroborated by the other detail level.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import {
  batteryArms as arms,
  frontArmPair,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { pairedParallelArms } from './parallelArmBarrels';
import { recessedArmBarrel } from './recessedArmBarrel';
import { stackedArmBarrels } from './stackedArmBarrels';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { wellGraph } from './stripWells';

function restore(
  original: IStripResult['surfaces'],
  strip: IStripResult,
  stacked: boolean,
): IStripResult | undefined {
  // A coarse trim of the combined receiver cannot be refined in place.
  // Start again only when there are no other accepted edits to lose.
  if (
    stacked &&
    strip.removals.some(
      (r) => !arms.includes(r.location) || r.kind !== 'trim' || r.axis,
    )
  )
    return;
  const surfaces = stacked ? original : strip.surfaces;
  const mesh = stripMesh(surfaces, G.Upper),
    edits = new StripEdits(mesh);
  const { height } = galleryBounds(surfaces);
  const data = stacked ? undefined : wellGraph(mesh);
  const removals: IRemoval[] = stacked ? [] : [...strip.removals];
  const warnings = [...strip.warnings];
  for (const location of arms) {
    const active = strip.removals.filter((r) => r.location === location);
    const warning = removalShortfall(
      { location, rear: false },
      active.length,
      2,
    );
    const index = warnings.indexOf(warning);
    if (index < 0 || active.length > 1 || active.some((r) => r.rear)) return;
    if (data) {
      if (active.length !== 1 || active[0].kind !== 'trim') return;
      const short = recessedArmBarrel(data, edits, active[0]);
      if (!short) return;
      removals[removals.indexOf(active[0])] = {
        ...active[0],
        stockSocketOrder: 1,
      };
      removals.push(short);
    } else {
      const pair = stackedArmBarrels(mesh, edits, location, height);
      if (!pair) return;
      removals.push(...pair);
    }
    warnings.splice(index, 1);
  }
  return { surfaces: edits.apply(surfaces), removals, warnings };
}

export function pairedArmBatteries(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  stripped: IArmStrips,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  const pair = frontArmPair(status);
  if (!pair) return;
  const [main, short] = pair;
  if (main === 'pulse.s3' && short === 'pulse.s2')
    return pairedParallelArms(stripped);
  const stacked = main === 'autocannon.s1.r5' && short === 'autocannon.s1.r2';
  if (!stacked && !(main === 'laser.s3' && short === 'laser.s2')) return;
  const high = restore(studio, stripped.high, stacked);
  const low = high && restore(board, stripped.low, stacked);
  return low && high && confirmedArmStrips(high, low);
}
