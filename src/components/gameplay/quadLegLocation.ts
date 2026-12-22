/**
 * Quad leg placement for presentation: the in-game record sheet labels and
 * the replay armor pips.
 *
 * A quad's legs occupy the runner's arm and leg slots. The shared
 * `CATALOG_TO_RUNNER_LOC` owns that placement (front legs in the arm slots,
 * rear legs in the leg slots; MegaMek 48fcb2f64 QuadMek.java:66-70,88-96 and
 * 570-578), so this lookup is derived from it rather than restated.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/armor-diagram/spec.md
 */

import type { QuadPipLocation } from '@/types/gameplay';

import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';
import { normalizeWeaponMountLocation } from '@/utils/gameplay/hullDownRestrictions';

export type QuadLegLocation = Exclude<QuadPipLocation, 'head' | 'centerTorso'>;

const QUAD_LEGS = [
  'frontLeftLeg',
  'frontRightLeg',
  'rearLeftLeg',
  'rearRightLeg',
] as const satisfies readonly QuadLegLocation[];

/** Runner slot for a code, snake_case, label or camelCase location string. */
function runnerSlot(raw: string): string | undefined {
  const mount = normalizeWeaponMountLocation(
    raw.replace(/([a-z])([A-Z])/g, '$1_$2'),
  );
  return typeof mount === 'string'
    ? CATALOG_TO_RUNNER_LOC[mount.toUpperCase()]
    : undefined;
}

const QUAD_LEG_BY_RUNNER_SLOT: ReadonlyMap<string, QuadLegLocation> = new Map(
  QUAD_LEGS.flatMap((leg): [string, QuadLegLocation][] => {
    const slot = runnerSlot(leg);
    return slot === undefined ? [] : [[slot, leg]];
  }),
);

/**
 * The quad leg a location string lands on (`LA`, `left_arm` and `FLL` all
 * give `frontLeftLeg`), or undefined for a head, torso or unknown location.
 */
export function quadLegAtLocation(raw: string): QuadLegLocation | undefined {
  const slot = runnerSlot(raw);
  return slot === undefined ? undefined : QUAD_LEG_BY_RUNNER_SLOT.get(slot);
}
