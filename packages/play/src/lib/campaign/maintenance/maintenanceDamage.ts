/**
 * What failed maintenance checks break. As in MekHQ e7adc2c6f
 * Maintenance.java:216-241, every armor location, structure location and
 * mounted item (`maintenanceParts.ts`) makes its own check, and each that
 * fails badly is damaged (Maintenance.java:498-515).
 *
 * More than three points destroy a part: all the armor of a location, or a
 * whole location of a 'Mech (MekLocation.java:431-465). The center torso is
 * kept at one point of structure, because no repair rebuilds a wrecked unit
 * here; so are the locations of a unit whose mounted items are not recorded.
 * Less damage never takes the last point of structure (Part.java:2001-2007).
 *
 * A damaged item counts as one critical hit and is out of use until replaced,
 * the same as one a battle broke.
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
import { entryAt } from '@/utils/indexed';

import { buildTicketsFromUnitState } from '../repair/repairQueueBuilder';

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
      ? component.hits.some(
          (hit) =>
            (part.weaponId !== undefined && hit.weaponId === part.weaponId) ||
            (hit.location === part.location &&
              hit.slotIndex >= part.slotIndex &&
              hit.slotIndex < part.slotIndex + part.slotCount),
        )
      : // Older records name the item alone.
        component.name === part.componentName &&
        (component.location === part.location ||
          component.location === 'unknown'),
  );
}

function brokenBy(
  { slotCount: _, ...part }: IUnitMountedPart,
  matchId: string,
): IDestroyedComponent {
  return {
    location: part.location,
    slot: part.slotIndex,
    componentType: part.componentType,
    name: part.componentName,
    destroyedAt: matchId,
    hits: [{ ...part, effect: 'Maintenance damage', destroyed: true }],
  };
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
      if (left <= 0 || gone(location)) return [];
      const cost = check();
      const lost =
        cost >= DESTROYED &&
        limits.mountedParts !== undefined &&
        !isCenterTorso(location);
      const points = lost ? left : Math.min(cost, left - 1);
      return points > 0
        ? [{ kind: 'structure', location, points, ...(lost && { lost }) }]
        : [];
    },
  );
  const items = (limits.mountedParts ?? []).filter(
    (part) => !gone(part.location) && !isBroken(state, part) && check() > 0,
  );
  const damages: IMaintenanceDamage[] = [
    ...armor,
    ...structure,
    ...items.map(({ location, componentName }) => ({
      kind: 'component' as const,
      location,
      points: 1,
      name: componentName,
    })),
  ];
  if (damages.length === 0) return undefined;

  const matchId = `maintenance-${day}`;
  const components = items.map((part) => brokenBy(part, matchId));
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
      destroyedComponents: [...from.destroyedComponents, ...components],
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
