/**
 * Locate a split mount's visible end without changing the equipment record.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  LOCATION_SLOT_COUNTS,
  MechLocation as L,
} from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { splitPartners } from '@/utils/construction/slotOperations/splitAllocation';
import { findContiguousSlotStarts } from '@/utils/construction/slotOperations/topology';

import type { IBarrelAxis } from './barrelAxis';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { pairedBarrel, pairedEnvelope } from './barrels';
import { rosterStatus, type IGalleryRoster } from './rosters';
import { splitArrow } from './splitArrow';
import { stripGalleryWeapons } from './strip';

interface ISplitArmCandidate {
  readonly location: L;
  readonly style: ModuleStyle;
  readonly roster: IGalleryRoster;
}

export interface ISplitArmPreview {
  readonly high: IStripResult;
  readonly low: IStripResult;
  readonly roster: IGalleryRoster;
  readonly boardAxes?: ReadonlyMap<IRemoval, IBarrelAxis>;
  readonly confirmed?: ReadonlySet<IRemoval>;
}

/** A split is a candidate, never proof of a visible barrel. Require one
 * complete arm-majority assignment with no competing forward hardware. */
export function splitArmCandidate(
  roster: IGalleryRoster,
  profile: 'standard' | 'lb-x' = 'standard',
): ISplitArmCandidate | undefined {
  const split = roster.loadout.filter(
    (m) => m.splitSlots && weaponModuleStyle(m),
  );
  if (split.length !== 1 || rosterStatus(roster, false).issues) return;
  const [gun] = split;
  const style = weaponModuleStyle(gun);
  if (
    !style ||
    (profile === 'lb-x'
      ? style !== 'autocannon.lb-x.s3.r20'
      : style !== 'autocannon.ultra.s3.r20' &&
        style !== 'artillery.arrow-iv.s3')
  )
    return;
  const parts = getSlotParts(gun);
  const [torso, arm] = parts;
  if (
    parts.length !== 2 ||
    !gun.location ||
    gun.isRearMounted !== false ||
    (torso.location !== L.RIGHT_TORSO && torso.location !== L.LEFT_TORSO) ||
    !isArmLocation(arm.location) ||
    !splitPartners(torso.location).includes(arm.location) ||
    arm.slots.length <= torso.slots.length ||
    arm.slots.length + torso.slots.length !== gun.criticalSlots ||
    !parts.every(
      ({ location, slots }) =>
        slots.every(
          (i) =>
            Number.isInteger(i) && i >= 0 && i < LOCATION_SLOT_COUNTS[location],
        ) && findContiguousSlotStarts(slots, slots.length).length === 1,
    ) ||
    roster.loadout.some(
      (m) =>
        m !== gun &&
        !m.isRearMounted &&
        (m.location === torso.location || m.location === arm.location) &&
        weaponModuleStyle(m),
    )
  )
    return;
  const loadout = roster.loadout.map((m) =>
    m === gun ? { ...m, ...arm, splitSlots: torso } : m,
  );
  return { location: arm.location, style, roster: { ...roster, loadout } };
}

export function splitArmPreview(
  studio: readonly IMiniatureSurface[],
  board: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  source: IGalleryRoster,
): ISplitArmPreview | undefined {
  const trial = splitArmCandidate(source);
  if (!trial) return;
  const { location, roster } = trial;
  const strip = (surfaces: readonly IMiniatureSurface[]) => {
    const result = stripGalleryWeapons(surfaces, geometry, roster.loadout);
    return trial.style === 'artillery.arrow-iv.s3'
      ? splitArrow(result, location)
      : result;
  };
  const high = strip(studio);
  if (!high) return;
  const low = strip(board);
  if (!low) return;
  const armRoot = (result: IStripResult) => {
    const roots = result.removals.filter(
      (r) => r.location === location && !r.rear,
    );
    if (roots.length === 1 && roots[0].kind === 'shell') return roots[0];
  };
  const a = armRoot(high),
    b = armRoot(low);
  if (!a?.axis || !b || !(pairedBarrel(b, a) || pairedEnvelope(b, a))) return;
  return { high, low, roster };
}
