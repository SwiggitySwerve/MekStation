/**
 * What failed maintenance checks break. As in MekHQ e7adc2c6f
 * Maintenance.java:216-241, every armor location, structure location and
 * mounted item (`maintenanceParts.ts`) makes its own check, and each that
 * fails badly is damaged (Maintenance.java:498-515).
 *
 * More than three points destroy a part: all the armor of a location, a whole
 * location of a 'Mech (MekLocation.java:431-465) or a VTOL's rotor
 * (TankLocation.java:363-368). The head, the cockpit and the rotor can go: the
 * unit then stays home until repaired (`whyUnitStaysHome`). These are kept at
 * one point of structure:
 * - the center torso, without which a 'Mech can never be repaired
 *   (`beyondRepair.ts`);
 * - a side torso with one or two engine slots, whose loss would not by itself
 *   keep the 'Mech home;
 * - a vehicle's turret, whose loss does not keep it home, and its other
 *   locations, whose loss can never be repaired;
 * - every location of a 'Mech whose mounted items are not recorded.
 * Less damage never takes the last point of structure (Part.java:2001-2007).
 *
 * A damaged item or actuator counts as one critical hit and is out of use
 * until replaced, the same as one a battle broke. A system takes as many hits
 * as the check costs, on slots not hit yet (Part.java:1975-1979), and every
 * slot when destroyed (MekGyro.java:206-222). The engine takes at most three
 * hits, which keep the unit home until it is repaired (EnginePart.java:249-276,
 * 279-352). All hits on one system are one record entry with one repair order.
 */
import type { IMaintenanceDamage } from '@/types/campaign/quality/IUnitQuality';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import {
  createInitialCombatState,
  isCenterTorso,
  type IDestroyedComponent,
  type IUnitCombatState,
  type IUnitMaxState,
  type IUnitMountedPart,
} from '@/types/campaign/UnitCombatState';
import { VTOLLocation } from '@/types/construction/UnitLocation';
import { ENGINE_DESTRUCTION_THRESHOLD } from '@/utils/gameplay/criticalHitResolution/constants';
import { isTrooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';
import { entryAt } from '@/utils/indexed';

import { buildTicketsFromUnitState } from '../repair/repairQueueBuilder';
import { WHOLE_SYSTEMS } from './maintenanceParts';

const DESTROYED = 4;

export interface IMaintenanceBreakage {
  readonly damages: readonly IMaintenanceDamage[];
  readonly state: IUnitCombatState;
  readonly tickets: readonly IRepairTicket[];
}

/** Whether the record already lists this item as out of use. */
function isBroken(
  { destroyedComponents }: IUnitCombatState,
  part: IUnitMountedPart,
): boolean {
  return destroyedComponents.some((component) =>
    component.hits
      ? component.hits.some((hit) =>
          // A weapon's id names it. A battle records every vehicle hit at
          // slot 0, so a slot alone says nothing about another weapon.
          part.weaponId !== undefined && hit.weaponId !== undefined
            ? hit.weaponId === part.weaponId
            : hit.componentType === part.componentType &&
              hit.location === part.location &&
              hit.slotIndex >= part.slotIndex &&
              hit.slotIndex < part.slotIndex + part.slotCount,
        )
      : // Older records name the item alone.
        component.name === part.componentName &&
        (component.location === part.location ||
          component.location === 'unknown'),
  );
}

const hitOn = (
  { slotCount: _, ...part }: IUnitMountedPart,
  effect = 'Maintenance damage',
) => ({ ...part, effect, destroyed: true });

/** The slots of one record entry: an item's one, or a system's hit slots. */
type Slots = readonly [IUnitMountedPart, ...IUnitMountedPart[]];

/** The record entry of an item, or of a system with all the slots hit. */
function brokenBy(
  slots: Slots,
  matchId: string,
  effect?: string,
): IDestroyedComponent {
  const [first] = slots;
  return {
    location: first.location,
    slot: first.slotIndex,
    componentType: first.componentType,
    name: first.componentName,
    destroyedAt: matchId,
    hits: slots.map((slot) => hitOn(slot, effect)),
  };
}

/** The slots one system's own check damages, and the entry that holds it. */
interface ISystemDamage {
  readonly slots: Slots;
  readonly held?: IDestroyedComponent;
}

/** Makes one check for each system that still has a slot to hit. */
function brokenSystems(
  parts: readonly IUnitMountedPart[],
  { destroyedComponents }: IUnitCombatState,
  gone: (location: string) => boolean,
  check: () => number,
): readonly ISystemDamage[] {
  return WHOLE_SYSTEMS.flatMap((system): ISystemDamage[] => {
    const slots = parts.filter((part) => part.componentType === system);
    const entries = destroyedComponents.filter(
      ({ componentType, name }) =>
        componentType === system ||
        slots.some((slot) => slot.componentName === name),
    );
    // An older record names the system without its hits: nothing to add to.
    if (entries.some(({ hits }) => !hits)) return [];
    const taken = entries.flatMap(({ hits }) => hits ?? []);
    const open = slots.filter(
      ({ location, slotIndex }) =>
        !gone(location) &&
        !taken.some(
          (hit) => hit.location === location && hit.slotIndex === slotIndex,
        ),
    );
    // Engine slots lost with their location count against the unit as well.
    const room =
      system === 'engine'
        ? ENGINE_DESTRUCTION_THRESHOLD -
          taken.length -
          slots.filter(({ location }) => gone(location)).length
        : open.length;
    if (open.length === 0 || room <= 0) return [];
    const cost = check();
    const [first, ...rest] = open.slice(
      0,
      Math.min(cost >= DESTROYED ? open.length : cost, room),
    );
    return first ? [{ slots: [first, ...rest], held: entries[0] }] : [];
  });
}

/**
 * Makes each part's own check. `check` rolls one and answers with the points
 * it costs. Undefined when nothing was damaged.
 */
export function breakParts(
  limits: IUnitMaxState,
  before: IUnitCombatState | undefined,
  check: () => number,
  day: string,
): IMaintenanceBreakage | undefined {
  const whole = createInitialCombatState({
    unitId: limits.unitId,
    armorPerLocation: limits.maxArmorPerLocation,
    structurePerLocation: limits.maxStructurePerLocation,
    ammoPerBin: limits.maxAmmoPerBin,
  });
  const state = before ?? whole;
  // Only a 'Mech has a center torso.
  const mech = Object.keys(limits.maxStructurePerLocation).some(isCenterTorso);
  /** A place maintenance never destroys; see the module comment. */
  const kept = (location: string): boolean => {
    const engineSlots = (limits.mountedParts ?? []).filter(
      (part) => part.componentType === 'engine' && part.location === location,
    ).length;
    return (
      isCenterTorso(location) ||
      (engineSlots > 0 && engineSlots < ENGINE_DESTRUCTION_THRESHOLD)
    );
  };
  const gone = (location: string): boolean =>
    state.destroyedLocations.includes(location) ||
    state.currentStructurePerLocation[location] === 0;
  const armor = Object.entries(limits.maxArmorPerLocation).flatMap(
    ([location, max]): IMaintenanceDamage[] => {
      const left = state.currentArmorPerLocation[location] ?? max;
      if (left <= 0 || gone(location)) return [];
      const cost = check();
      const points = cost >= DESTROYED ? left : Math.min(cost, left);
      return points > 0 ? [{ kind: 'armor', location, points }] : [];
    },
  );
  const structure = Object.entries(limits.maxStructurePerLocation).flatMap(
    ([location, max]): IMaintenanceDamage[] => {
      const left = state.currentStructurePerLocation[location] ?? max;
      // Troopers are not parts, so no check is made for them.
      if (left <= 0 || gone(location) || isTrooperLocation(location)) return [];
      const cost = check();
      const lost =
        cost >= DESTROYED &&
        (location === VTOLLocation.ROTOR ||
          (mech && limits.mountedParts !== undefined && !kept(location)));
      const points = lost ? left : Math.min(cost, left - 1);
      return points > 0
        ? [{ kind: 'structure', location, points, ...(lost && { lost }) }]
        : [];
    },
  );
  const parts = limits.mountedParts ?? [];
  const items = parts.filter(
    (part) =>
      !(WHOLE_SYSTEMS as readonly string[]).includes(part.componentType) &&
      !gone(part.location) &&
      !isBroken(state, part) &&
      check() > 0,
  );
  const systems = brokenSystems(
    parts,
    state,
    (location) =>
      gone(location) ||
      structure.some((damage) => damage.lost && damage.location === location),
    check,
  );
  const broken = [
    ...items.map((part): Slots => [part]),
    ...systems.map(({ slots }) => slots),
  ];
  const damages: IMaintenanceDamage[] = [
    ...armor,
    ...structure,
    ...broken.map(([{ location, componentName }]) => ({
      kind: 'component' as const,
      location,
      points: 1,
      name: componentName,
    })),
  ];
  if (damages.length === 0) return undefined;

  const matchId = `maintenance-${day}`;
  // A system already on record takes the new hits into its entry, whose
  // repair order covers them.
  const components = [
    // A vehicle's lost weapon is counted by the effect a battle gives it.
    ...items.map((part) =>
      brokenBy([part], matchId, mech ? undefined : 'weapon_destroyed'),
    ),
    ...systems
      .filter(({ held }) => !held)
      .map(({ slots }) => brokenBy(slots, matchId)),
  ];
  const hurt = (from: IUnitCombatState): IUnitCombatState => {
    const armorLeft = { ...from.currentArmorPerLocation };
    const structureLeft = { ...from.currentStructurePerLocation };
    for (const { kind, location, points } of [...armor, ...structure]) {
      const [left, full] =
        kind === 'armor'
          ? [armorLeft, whole.currentArmorPerLocation]
          : [structureLeft, whole.currentStructurePerLocation];
      left[location] = (left[location] ?? entryAt(full, location)) - points;
    }
    return {
      ...from,
      currentArmorPerLocation: armorLeft,
      currentStructurePerLocation: structureLeft,
      destroyedLocations: [
        ...from.destroyedLocations,
        ...structure.filter(({ lost }) => lost).map(({ location }) => location),
      ],
      destroyedComponents: [
        ...from.destroyedComponents.map((component) => {
          const more = systems.find(({ held }) => held === component);
          return more
            ? {
                ...component,
                hits: [
                  ...(component.hits ?? []),
                  ...more.slots.map((slot) => hitOn(slot)),
                ],
              }
            : component;
        }),
        ...components,
      ],
    };
  };
  return {
    damages,
    state: hurt(state),
    // Only this damage: a battle's own is on order already.
    tickets: buildTicketsFromUnitState({
      state: hurt(whole),
      maxState: limits,
      matchId,
      createdAt: `${day}T00:00:00.000Z`,
    }).map((ticket) => ({
      ...ticket,
      source: 'maintenance',
      // A part's ticket keeps the id it was numbered under, so completing it
      // replaces that slot and no other part of the same name.
      matchId: ticket.kind === 'component' ? matchId : null,
    })),
  };
}
