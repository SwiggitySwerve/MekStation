/** The objectives a host can choose for a match, as the draft stores them. */
import type { IMatchDraft } from '@/lib/multiplayer/client/matchDraft';
import type { IMatchConfig } from '@/lib/multiplayer/server/IMatchStore';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { hasTwoSides } from '@/types/multiplayer/Lobby';
import { missionGoal } from '@/utils/gameplay/objectives/battleMissionText';
import {
  missionVictoryToken,
  recordedMission,
} from '@/utils/gameplay/objectives/missionCondition';

export const CUSTOM_OBJECTIVE = 'custom';

export const OBJECTIVE_NEEDS_TWO_SIDES =
  'In a free-for-all the last one with a unit on the field wins.';

const goalOf = (mission: EncounterMission) =>
  missionGoal({ units: {} }, mission);

const MISSIONS: readonly (EncounterMission & {
  readonly label: string;
  readonly summary: string;
})[] = (
  [
    { kind: 'base', attacker: 'player' },
    { kind: 'base', attacker: 'opponent' },
    { kind: 'breakthrough', attacker: 'player' },
    { kind: 'breakthrough', attacker: 'opponent' },
    { kind: 'control_points', attacker: 'player' },
  ] as const
).map((mission) => {
  const side = mission.attacker === 'player' ? 'Alpha' : 'Bravo';
  const { label, detail } = goalOf(mission);
  return {
    ...mission,
    label:
      mission.kind === 'control_points' ? label : `${label}, ${side} Attacks`,
    summary:
      mission.kind === 'base'
        ? 'The attackers must hold the base 2 turns in a row with more units within 1 hex than the other side. After the last turn whoever holds it wins.'
        : mission.kind === 'breakthrough'
          ? '66% of the attackers must leave over the far edge before the turns run out. Crippled units do not count.'
          : `${detail} After the last turn the side with more victory points wins.`,
  };
});

export const OBJECTIVE_OPTIONS = [
  { value: '', label: 'Destroy All Enemies' },
  ...MISSIONS.map((mission) => ({
    value: missionVictoryToken(mission),
    label: mission.label,
  })),
  { value: CUSTOM_OBJECTIVE, label: 'Custom Objective' },
];

/** How the chosen objective is won, for the form. */
export function objectiveSummary(objective: string | undefined): string {
  if (objective === CUSTOM_OBJECTIVE)
    return 'People decide when it is met: the host as game master, or both sides together.';
  return (
    MISSIONS.find((each) => missionVictoryToken(each) === objective)?.summary ??
    'The last side with a unit on the field wins.'
  );
}

/** The objective played for: attackers, defenders and claims need two sides. */
export function playedObjective({
  layout,
  objective,
}: Pick<IMatchDraft, 'layout' | 'objective'>): string {
  return hasTwoSides(layout) ? (objective ?? '') : '';
}

/** What the match is created with; nothing for Destroy All Enemies. */
export function objectiveConfig(
  draft: Pick<IMatchDraft, 'layout' | 'objective' | 'customObjective'>,
): Pick<IMatchConfig, 'mission' | 'customObjective'> {
  const objective = playedObjective(draft);
  if (objective === CUSTOM_OBJECTIVE)
    return { customObjective: draft.customObjective?.trim() ?? '' };
  const mission = recordedMission([objective]);
  return mission ? { mission } : {};
}

/** The objective's name for the list of what was set up. */
export function objectiveLabel(objective: string | undefined): string {
  return (
    OBJECTIVE_OPTIONS.find(({ value }) => value === (objective ?? ''))?.label ??
    OBJECTIVE_OPTIONS[0].label
  );
}
