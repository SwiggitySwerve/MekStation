/**
 * Document mount ids (0c-UUID-001).
 *
 * The id names the mount by what the committed unit says: location, equipment
 * and either its source ordinal (equipment array) or every critical-slot cell
 * it occupies (recovered from the critical-slot table). Two loads of one unit
 * therefore give one id, so VAL-UNIV-015 issue fields
 * (`criticalSlots.<instanceId>`) are reproducible. Ids only need to be unique
 * within one unit: source ids start `mount:<location>:`, recovered ids start
 * `mount:recovered:`, and recovered mounts never share a cell, except the two
 * ammunition bins of a superheavy slot, whose second id ends in `:2`.
 */

/** Allocate once per equipment list. Equal types in one location count from 0. */
export function createSourceMountIdAllocator(): (
  location: string | undefined,
  equipmentId: string,
) => string {
  const ordinals = new Map<string, number>();
  return (location: string | undefined, equipmentId: string) => {
    const key = `${location}\0${equipmentId}`;
    const ordinal = ordinals.get(key) ?? 0;
    ordinals.set(key, ordinal + 1);
    return `mount:${location ?? 'unplaced'}:${equipmentId}:${ordinal}`;
  };
}

/**
 * The one owner of a saved installation link. A link names the selected
 * installation by `idOf`, and is written as that installation's `writtenId`,
 * so it follows the installation through a move or reorder. A link whose
 * installation is not in `equipment` is written as absent: its raw id could
 * name a different copy that a later reopen mints with the same id.
 */
export function createLinkedAmmoWriter<T>(
  equipment: readonly T[],
  idOf: (item: T) => string,
  writtenId: (item: T) => string,
): (linkedAmmoId: string | undefined) => string | undefined {
  let links: Map<string, string> | undefined;
  return (linkedAmmoId) => {
    if (!linkedAmmoId) return undefined;
    links ??= new Map(equipment.map((item) => [idOf(item), writtenId(item)]));
    return links.get(linkedAmmoId);
  };
}

/** Links written as the document mount ids a reopen mints (`equipmentMapping`). */
export function createSourceMountLinkWriter<
  T extends { readonly location?: string; readonly equipmentId: string },
>(
  equipment: readonly T[],
  idOf: (item: T) => string,
): (linkedAmmoId: string | undefined) => string | undefined {
  const nextMountId = createSourceMountIdAllocator();
  return createLinkedAmmoWriter(equipment, idOf, (item) =>
    nextMountId(item.location, item.equipmentId),
  );
}

/**
 * `parts` are the mount's cells per location (as getSlotParts returns them).
 * A mount that occupies no cell cannot be named uniquely, so that is a hard
 * failure here rather than a shared id.
 */
export function recoveredMountInstanceId(
  equipmentId: string,
  parts: readonly { location: string; slots: readonly number[] }[],
  copy = 0,
): string {
  if (!parts.some((part) => part.slots.length > 0))
    throw new Error(`Recovered mount ${equipmentId} occupies no critical slot`);
  const cells = parts
    .map(
      ({ location, slots }) =>
        `${location}@${[...slots].sort((a, b) => a - b).join(',')}`,
    )
    .join('|');
  return `mount:recovered:${equipmentId}:${cells}${copy > 0 ? `:${copy + 1}` : ''}`;
}
