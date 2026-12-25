import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  getLocationsForConfig,
  isLegLocation,
  MechConfiguration,
} from '@/types/construction/MechConfigurationSystem';

import { getSlotParts } from './parts';

interface ISpreadRule {
  readonly covers: (location: MechLocation) => boolean;
  readonly slotsEach: number;
  /** MekUtil.java:1313-1322 (MegaMekLab 62bf193). */
  readonly notOnLam?: true;
}

/**
 * Items that fill a fixed number of slots in each of several locations, as one
 * mount: MekUtil.createSpreadMounts (MegaMekLab 62bf193) and TestMek.java:388-409
 * (MegaMek 48fcb2f64).
 */
const SPREAD_RULES: ReadonlyMap<string, ISpreadRule> = new Map<
  string,
  ISpreadRule
>([
  [
    'blue-shield-particle-field-damper',
    {
      covers: (location: MechLocation) => location !== MechLocation.HEAD,
      slotsEach: 1,
      notOnLam: true,
    },
  ],
  [
    'environmental-sealing-mech',
    { covers: () => true, slotsEach: 1, notOnLam: true },
  ],
  ['talons', { covers: isLegLocation, slotsEach: 2 }],
]);

export interface ISpreadPlan {
  readonly locations: readonly MechLocation[];
  readonly slotsEach: number;
  /** The whole item; also on a frame that cannot carry it, where it then stays
   * without a place. */
  readonly criticalSlots: number;
}

/** The locations a spread item fills on this frame; undefined for other items.
 * A frame that cannot carry the item gives a plan without locations. */
export function spreadPlan(
  equipmentId: string,
  configuration: MechConfiguration,
): ISpreadPlan | undefined {
  const rule = SPREAD_RULES.get(equipmentId);
  if (!rule) return undefined;
  const covered = getLocationsForConfig(configuration).filter(rule.covers);
  return {
    locations:
      rule.notOnLam && configuration === MechConfiguration.LAM ? [] : covered,
    slotsEach: rule.slotsEach,
    criticalSlots: covered.length * rule.slotsEach,
  };
}

/**
 * A spread item with the slot count this frame gives it. A mount that no longer
 * fills exactly its locations loses its slots, so it is offered for placing.
 */
export function fitSpreadItem(
  item: IMountedEquipmentInstance,
  configuration: MechConfiguration,
): IMountedEquipmentInstance {
  const plan = spreadPlan(item.equipmentId, configuration);
  if (!plan) return item;
  const { criticalSlots } = plan;
  if (!item.location || fillsPlan(item, plan))
    return { ...item, criticalSlots };
  return {
    ...item,
    criticalSlots,
    location: undefined,
    slots: undefined,
    spreadSlots: undefined,
  };
}

/** Does the mount hold its slots in every location of the plan and no other? */
export function fillsPlan(
  item: IMountedEquipmentInstance,
  plan: ISpreadPlan,
): boolean {
  const parts = getSlotParts(item);
  return (
    parts.length === plan.locations.length &&
    plan.locations.every(
      (location) =>
        parts.find((part) => part.location === location)?.slots.length ===
        plan.slotsEach,
    )
  );
}

/** The chosen location first, then the others; undefined when one is missing. */
export function spreadPlacement(
  plan: ISpreadPlan,
  first: MechLocation,
  slotsAt: (location: MechLocation) => readonly number[] | undefined,
):
  | (ICriticalSlotPart & { readonly spreadSlots: readonly ICriticalSlotPart[] })
  | undefined {
  if (!plan.locations.includes(first)) return undefined;
  const parts: ICriticalSlotPart[] = [];
  for (const location of plan.locations) {
    const slots = slotsAt(location);
    if (slots?.length !== plan.slotsEach) return undefined;
    parts.push({ location, slots });
  }
  const primary = parts.find((part) => part.location === first);
  return (
    primary && {
      ...primary,
      spreadSlots: parts.filter((part) => part !== primary),
    }
  );
}
