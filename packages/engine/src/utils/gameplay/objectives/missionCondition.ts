/**
 * How a battle records a mission it is set up with. Kept apart from the rule in
 * `battleMission.ts`, which needs the whole combat code: setups and match lists
 * only read the record.
 */
import { z } from 'zod';

import type { IGameConfig } from '@/types/gameplay';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { BATTLE_MISSION_KINDS } from '@/types/scenario/BattleMission';

import type { IBoardSize } from '../boardShape';

const TOKEN = 'mission:';

/** A mission as a request names it. */
export const encounterMissionSchema = z.strictObject({
  kind: z.enum(BATTLE_MISSION_KINDS),
  attacker: z.enum(['player', 'opponent']),
});

/** How a battle opening records the condition, in `config.victoryConditions`. */
export function missionVictoryToken({
  kind,
  attacker,
}: EncounterMission): string {
  return `${TOKEN}${kind}:${attacker}`;
}

/** Refuses a mission on a rectangle: its points, edges and roads are a hexagon's. */
export function assertMissionFits(
  mission: EncounterMission | null | undefined,
  { halfWidth }: IBoardSize,
): void {
  if (mission && halfWidth !== undefined)
    throw new Error('A mission needs a hexagonal map.');
}

/** The recorded mission, or undefined when the battle was set up without one. */
export function recordedMission(
  conditions: IGameConfig['victoryConditions'] | undefined,
): EncounterMission | undefined {
  const [name, side] =
    conditions
      ?.find((entry) => entry.startsWith(TOKEN))
      ?.slice(TOKEN.length)
      .split(':') ?? [];
  const kind = BATTLE_MISSION_KINDS.find((each) => each === name);
  if (!kind || (side !== 'player' && side !== 'opponent')) return undefined;
  return { kind, attacker: side };
}
