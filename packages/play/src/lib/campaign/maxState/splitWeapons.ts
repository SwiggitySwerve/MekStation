/**
 * Where else the slots of a weapon are when it is split over two locations. A
 * saved part list names such a weapon by its first location alone. The rest is
 * read from the design and kept here, in memory only, for each unit and version
 * of its design.
 */
import type { IAdaptedUnit } from '@/engine/adapters/CompendiumAdapter';
import type {
  IUnitMaxState,
  IUnitMountedPart,
} from '@/types/campaign/UnitCombatState';

/** The locations of each split weapon, by its id. */
type SplitWeapons = ReadonlyMap<string, ReadonlySet<string>>;

const known = new Map<string, SplitWeapons>();

const keyOf = ({
  unitId,
  assignedCopy,
  designRevision,
  mountedParts = [],
}: IUnitMaxState): string =>
  JSON.stringify([
    unitId,
    // Two versions of a design can name the same weapons and split them
    // differently.
    assignedCopy?.digest ?? designRevision,
    mountedParts.flatMap(({ weaponId, location }) =>
      weaponId === undefined ? [] : [weaponId, location],
    ),
  ]);

/** Whether the design still has to be read for these limits. */
export const lacksSplitWeapons = (limits: IUnitMaxState): boolean =>
  !!limits.mountedParts?.some(({ weaponId }) => weaponId !== undefined) &&
  !known.has(keyOf(limits));

export function rememberSplitWeapons(
  limits: IUnitMaxState,
  { criticalSlotManifest }: Pick<IAdaptedUnit, 'criticalSlotManifest'>,
): void {
  const places = new Map<string, Set<string>>();
  for (const [location, slots] of Object.entries(criticalSlotManifest ?? {}))
    for (const { weaponId } of slots)
      if (weaponId !== undefined)
        places.set(
          weaponId,
          (places.get(weaponId) ?? new Set<string>()).add(location),
        );
  known.set(
    keyOf(limits),
    new Map([...places].filter(([, { size }]) => size > 1)),
  );
}

/** Limits just read from the design, and what a load keeps in their place. */
export function sameSplitWeapons(
  read: IUnitMaxState,
  kept: IUnitMaxState,
): void {
  const split = known.get(keyOf(read));
  if (split) known.set(keyOf(kept), split);
}

/** The parts with a slot in one of these locations. */
export function partsMountedIn(
  limits: IUnitMaxState,
  places: readonly string[],
): readonly IUnitMountedPart[] {
  const split = known.get(keyOf(limits));
  return (limits.mountedParts ?? []).filter(({ location, weaponId }) =>
    [location, ...(split?.get(weaponId ?? '') ?? [])].some((place) =>
      places.includes(place),
    ),
  );
}
