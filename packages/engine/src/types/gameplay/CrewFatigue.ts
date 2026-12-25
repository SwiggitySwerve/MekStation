/**
 * The campaign fatigue a crew takes into battle. Only a battle started by a
 * campaign with fatigue on records it; a unit without it never tires.
 */
import { z } from 'zod';

export const crewFatigueSchema = z.strictObject({
  /** The highest effective fatigue of the crew, 0 or more. */
  points: z.number().int().min(0),
  /** Seats of a multi-crew cockpit; absent means one. */
  slots: z.number().int().min(2).optional(),
  /**
   * On a unit that arrives late: its rounds count from its arrival. In a battle
   * recorded before this such a unit counts them from round 1 and goes on so.
   */
  fromArrival: z.literal(true).optional(),
});

export type ICrewFatigue = z.infer<typeof crewFatigueSchema>;

/** The same on a unit in battle, with the rounds it has fought so far. */
export interface ICrewFatigueState extends ICrewFatigue {
  /** The rounds begun on the map; absent means the first. */
  readonly round?: number;
}
