/**
 * When a force that is not at the battle yet arrives, as MekHQ e7adc2c works it
 * out (`AtBDynamicScenarioFactory.java:5354-5418`, speed `:5465-5488`). Our
 * units carry their design's movement here, not what damage has left of it.
 */
import { z } from 'zod';

import type { IAdaptedUnit } from '@/engine/types';

import { isLamUnitType } from '@/utils/unit/mekUnitTypeTokens';

/** The way a unit with 1 MP covers in as many turns. */
const ARRIVAL_SCALE = 25;

type Mover = Pick<
  IAdaptedUnit,
  | 'walkMP'
  | 'jumpMP'
  | 'infantryInit'
  | 'battleArmorInit'
  | 'aerospaceInit'
  | 'unitType'
>;

/**
 * How fast a unit comes: its walking MP, and one more with jump jets; infantry
 * that can jump comes by jumping. A Land-Air 'Mech, and an aircraft that is not
 * spheroid, comes twice as fast.
 */
export function arrivalSpeed({
  walkMP,
  jumpMP,
  infantryInit,
  battleArmorInit,
  aerospaceInit,
  unitType,
}: Mover): number {
  const infantry = infantryInit !== undefined || battleArmorInit !== undefined;
  const speed = jumpMP > 0 ? (infantry ? jumpMP : walkMP + 1) : walkMP;
  const flies =
    isLamUnitType((unitType ?? '').toLowerCase().replace(/[^a-z]/g, '')) ||
    (aerospaceInit !== undefined && !aerospaceInit.spheroid);
  return flies ? speed * 2 : speed;
}

/**
 * The turn a group arrives: all of it with its slowest unit, `sooner` turns
 * earlier by its commander's Strategy. A group held up takes two or three times
 * as long. Turn 0 or 1 is the start of the battle.
 */
export function arrivalTurn(
  speeds: readonly number[],
  { sooner = 0, delay = 1 }: { sooner?: number; delay?: 1 | 2 | 3 } = {},
): number {
  return Math.max(
    0,
    ...speeds.map(
      (speed) =>
        Math.floor((ARRIVAL_SCALE * delay) / Math.max(1, speed)) - sooner,
    ),
  );
}

/** The last turn a unit can be set to arrive. */
export const LAST_ARRIVAL_TURN = 99;

/** An encounter's late units: the turn each force slot arrives, by slot id. */
export const arrivalTurnsSchema = z.record(
  z.string(),
  z.number().int().min(2).max(LAST_ARRIVAL_TURN),
);

/** Who starts in which vehicle, both by their slot id. */
export const startAboardSchema = z.record(z.string(), z.string());

/**
 * The turns of one side's slots. A side never starts with nobody on the map:
 * when all of its units would come later, the first of them start on it. A unit
 * inside a vehicle (`carriers`, by slot) comes with it.
 */
export function arrivalsOfSide(
  slotIds: readonly string[],
  arrivals: Readonly<Record<string, number>> | null | undefined,
  carriers?: Readonly<Record<string, string>> | null,
): (slotId: string) => { readonly arrivesOnTurn?: number } {
  const turnOf = (id: string) => arrivals?.[carriers?.[id] ?? id] ?? 1;
  const first = Math.min(...slotIds.map(turnOf));
  return (id) => {
    const turn = turnOf(id);
    return turn > first ? { arrivesOnTurn: turn } : {};
  };
}
