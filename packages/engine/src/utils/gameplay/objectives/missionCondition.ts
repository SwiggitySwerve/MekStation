/**
 * How a battle records a mission it is set up with. Kept apart from the rule in
 * `battleMission.ts`, which needs the whole combat code: setups and match lists
 * only read the record.
 */
import { z } from 'zod';

import type { IGameConfig } from '@/types/gameplay';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { ENCOUNTER_MISSION_KINDS } from '@/types/scenario/BattleMission';

const TOKEN = 'mission:';

/** A mission as a request names it. */
export const encounterMissionSchema = z.strictObject({
  kind: z.enum(ENCOUNTER_MISSION_KINDS),
  attacker: z.enum(['player', 'opponent']),
});

/** How a battle opening records the condition, in `config.victoryConditions`. */
export function missionVictoryToken({
  kind,
  attacker,
}: EncounterMission): string {
  return `${TOKEN}${kind}:${attacker}`;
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
  const kind = ENCOUNTER_MISSION_KINDS.find((each) => each === name);
  if (!kind || (side !== 'player' && side !== 'opponent')) return undefined;
  return { kind, attacker: side };
}
