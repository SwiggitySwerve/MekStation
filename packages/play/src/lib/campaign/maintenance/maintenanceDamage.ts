/**
 * What a very bad maintenance check breaks: armor or structure of one location,
 * each as likely as the next. MekHQ e7adc2c6f damages every part whose own
 * check fails (Maintenance.java:498); here one check stands for the unit.
 *
 * Structure never falls below one point (Part.java:2007), and more than three
 * points take all the armor of a location. MekHQ then also takes away a whole
 * location or weapon. That is left out: the damage record of a unit names
 * weapons only once a battle has broken them.
 */
import type { IMaintenanceDamage } from '@/types/campaign/quality/IUnitQuality';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import {
  createInitialCombatState,
  type IUnitCombatState,
  type IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import { entryAt } from '@/utils/indexed';

import { buildTicketsFromUnitState } from '../repair/repairQueueBuilder';

const DESTROYED = 4;

export interface IMaintenanceBreakage {
  readonly damage: IMaintenanceDamage;
  readonly state: IUnitCombatState;
  readonly tickets: readonly IRepairTicket[];
}

/** Undefined when the unit has nothing left that a check can break. */
export function breakPart(
  limits: IUnitMaxState,
  before: IUnitCombatState | undefined,
  points: number,
  day: string,
  random: () => number,
): IMaintenanceBreakage | undefined {
  const whole = createInitialCombatState({
    unitId: limits.unitId,
    armorPerLocation: limits.maxArmorPerLocation,
    structurePerLocation: limits.maxStructurePerLocation,
    ammoPerBin: limits.maxAmmoPerBin,
  });
  const state = before ?? whole;
  const armor = Object.entries(limits.maxArmorPerLocation).map(
    ([location, max]) => {
      const left = state.currentArmorPerLocation[location] ?? max;
      return {
        kind: 'armor' as const,
        location,
        points: points >= DESTROYED ? left : Math.min(points, left),
      };
    },
  );
  const structure = Object.entries(limits.maxStructurePerLocation).map(
    ([location, max]) => ({
      kind: 'structure' as const,
      location,
      points: Math.min(
        points,
        (state.currentStructurePerLocation[location] ?? max) - 1,
      ),
    }),
  );
  const parts = [...armor, ...structure].filter((part) => part.points > 0);
  const damage = parts[Math.floor(random() * parts.length)];
  if (!damage) return undefined;

  const hurt = (from: IUnitCombatState): IUnitCombatState => {
    const field =
      damage.kind === 'armor'
        ? 'currentArmorPerLocation'
        : 'currentStructurePerLocation';
    const left =
      from[field][damage.location] ?? entryAt(whole[field], damage.location);
    return {
      ...from,
      [field]: { ...from[field], [damage.location]: left - damage.points },
    };
  };
  return {
    damage,
    state: hurt(state),
    // Only this damage: a battle's own is on order already.
    tickets: buildTicketsFromUnitState({
      state: hurt(whole),
      maxState: limits,
      matchId: `maintenance-${day}`,
      createdAt: `${day}T00:00:00.000Z`,
    }).map((ticket) => ({ ...ticket, source: 'maintenance', matchId: null })),
  };
}
