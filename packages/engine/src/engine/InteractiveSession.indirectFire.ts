/**
 * Interactive Session — indirect-fire collaborator.
 *
 * Implements `computeIndirectFireContext`, delegating represented spotter
 * eligibility, target beacons, occupied DropShip / altitude / offMap LOS,
 * and indirect-fire resolution to the single shared owner
 * `packages/engine/src/utils/gameplay/indirectFireSpotters.ts`.
 */

import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';
import type { IResolveRepresentedIndirectFireInput } from '@/utils/gameplay/indirectFireResolution';

import { resolveRepresentedIndirectFire } from '@/utils/gameplay/indirectFireResolution';

/**
 * Derive `IIndirectFireResolution` for an attack declared from
 * `attackerId` using `weaponId` at `targetHex`.
 *
 * Pure collaborator — delegates represented spotter eligibility, occupied
 * direct/spotter LOS, airborne/altitude/offMap gates, and beacon resolution
 * to `resolveRepresentedIndirectFire`.
 */
export function computeIndirectFireContext(
  input: IResolveRepresentedIndirectFireInput,
): IIndirectFireResolution {
  return resolveRepresentedIndirectFire(input).resolution;
}
