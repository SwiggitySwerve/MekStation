/**
 * Which damaged parts survive a refit. "A refit repairs nothing" covers the
 * parts it keeps or moves; a part the new design no longer has took its
 * damage with it, and nothing is left to repair.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IRefitOrder, RefitDesignPart } from '@/types/campaign/Refit';
import type { IDestroyedComponent } from '@/types/campaign/UnitCombatState';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { itemAt } from '@/utils/indexed';

type SlottedDesign = Pick<IAdaptedUnit, 'criticalSlotManifest'>;

/**
 * The parts a refit order records; undefined when the design has no slots.
 * Without the design from before the refit, no part is marked as added.
 */
export function refitDesignParts(
  design: SlottedDesign,
  before: SlottedDesign | undefined,
): readonly RefitDesignPart[] | undefined {
  const added = (location: string, slotIndex: number, name: string): boolean =>
    before?.criticalSlotManifest !== undefined &&
    !before.criticalSlotManifest[location]?.some(
      (slot) => slot.slotIndex === slotIndex && slot.componentName === name,
    );
  return (
    design.criticalSlotManifest &&
    Object.entries(design.criticalSlotManifest).flatMap(([location, slots]) =>
      slots.map(
        ({
          slotIndex,
          componentType,
          componentName,
          weaponId,
          ammoBinId,
        }): RefitDesignPart => ({
          location,
          slotIndex,
          componentType,
          componentName,
          ...(weaponId !== undefined && { weaponId }),
          ...(ammoBinId !== undefined && { ammoBinId }),
          ...(added(location, slotIndex, componentName) && { added: true }),
        }),
      ),
    )
  );
}

/** The slots of one mounted item name it by its weapon or bin id. */
function mountOf(part: RefitDesignPart): string {
  return (
    part.weaponId ??
    part.ammoBinId ??
    `${part.location} ${part.slotIndex} ${part.componentName}`
  );
}

function samePlace(part: RefitDesignPart, hit: CarriedCriticalHit): boolean {
  return part.location === hit.location && part.slotIndex === hit.slotIndex;
}

/** The hit as it lands on the same item of the new design. */
function hitOn(
  {
    linkedCriticalWeaponId,
    linkedCriticalWeaponName,
    ...hit
  }: CarriedCriticalHit,
  part: RefitDesignPart,
): CarriedCriticalHit {
  const { weaponId, ammoBinId, ...rest } = hit;
  const moved = !samePlace(part, hit) || weaponId !== part.weaponId;
  return {
    ...rest,
    location: part.location,
    slotIndex: part.slotIndex,
    ...(weaponId && part.weaponId && { weaponId: part.weaponId }),
    ...(ammoBinId && part.ammoBinId && { ammoBinId: part.ammoBinId }),
    // A linked weapon is named by the old design's ids once anything moved.
    ...(!moved && linkedCriticalWeaponId && { linkedCriticalWeaponId }),
    ...(!moved && linkedCriticalWeaponName && { linkedCriticalWeaponName }),
  };
}

/**
 * The damaged parts the new design still has. An item is the same one when it
 * sits in the same slot under the same name, and otherwise when the refit
 * added an item of that name: it moved this one. The recorded place stays,
 * because open repair tickets name it. `onRecord` are parts already placed in
 * the new design; no moved part is taken for one of them.
 */
export function damagedPartsAfterRefit(
  damaged: readonly IDestroyedComponent[],
  parts: readonly RefitDesignPart[] | undefined,
  onRecord: readonly IDestroyedComponent[] = [],
): readonly IDestroyedComponent[] {
  if (!parts) return damaged;
  const claimed = new Set(
    onRecord
      .flatMap(({ hits = [] }) => hits)
      .flatMap((hit) => parts.filter((part) => samePlace(part, hit)))
      .map(mountOf),
  );
  const inPlace = new Map<IDestroyedComponent, IDestroyedComponent>();
  for (const component of damaged) {
    const hits = (component.hits ?? []).flatMap((hit) => {
      const part = parts.find(
        (candidate) =>
          samePlace(candidate, hit) &&
          candidate.componentName === hit.componentName,
      );
      if (!part) return [];
      claimed.add(mountOf(part));
      return [hitOn(hit, part)];
    });
    if (hits.length > 0) inPlace.set(component, { ...component, hits });
  }
  return damaged.flatMap((component) => {
    const kept = inPlace.get(component);
    if (kept) return [kept];
    // Older records name the part alone, so any part of that name may be it.
    if (!component.hits?.length)
      return parts.some((part) => part.componentName === component.name)
        ? [component]
        : [];
    const moved = parts.find(
      (part) =>
        part.added &&
        part.componentName === component.name &&
        !claimed.has(mountOf(part)),
    );
    if (!moved) return [];
    claimed.add(mountOf(moved));
    return [{ ...component, hits: [hitOn(itemAt(component.hits, 0), moved)] }];
  });
}

/**
 * What fills the slots after each refit a unit had since a battle was launched,
 * the oldest first. MekHQ never works on a deployed unit (Unit.java:379-380);
 * here a battle may stay open for days, so its hits follow the refits instead.
 * The last refit always counts: a battle fought after it hit parts that are in
 * their place in that design, and those stay as they are.
 */
export function refitsToCarryHitsThrough(
  orders: readonly (Pick<IRefitOrder, 'unitId' | 'status' | 'completedOn'> & {
    readonly targetDesign?: Pick<
      NonNullable<IRefitOrder['targetDesign']>,
      'parts'
    >;
  })[],
  unitId: string,
  launchedOn: string | undefined,
): readonly (readonly RefitDesignPart[] | undefined)[] {
  const done = orders.filter(
    (order) => order.unitId === unitId && order.status === 'completed',
  );
  return done
    .filter(
      ({ completedOn }, index) =>
        index === done.length - 1 ||
        (launchedOn !== undefined &&
          completedOn !== undefined &&
          completedOn.slice(0, 10) >= launchedOn.slice(0, 10)),
    )
    .map(({ targetDesign }) => targetDesign?.parts);
}
