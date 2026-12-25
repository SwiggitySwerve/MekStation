/** What a battle mission says on screen. The rule is in `battleMission.ts`. */
import type { IGameState } from '@/types/gameplay';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { IBattleMission } from '@/types/scenario/BattleMission';

import { exitProgress } from './battleMission';

type Side = `${GameSide}`;
type MissionState = Pick<
  IGameState,
  'fogView' | 'mission' | 'objectives' | 'units' | 'victoryPoints'
>;

const LABELS: Readonly<
  Record<
    IBattleMission['kind'],
    {
      readonly neutral: string;
      readonly attacker: string;
      readonly defender: string;
    }
  >
> = {
  base: {
    neutral: 'Base',
    attacker: 'Take the Base',
    defender: 'Hold the Base',
  },
  breakthrough: {
    neutral: 'Breakthrough',
    attacker: 'Break Through',
    defender: 'Stop the Breakthrough',
  },
  convoy: {
    neutral: 'Convoy',
    attacker: 'Escort the Convoy',
    defender: 'Stop the Convoy',
  },
  control_points: {
    neutral: 'Control Points',
    attacker: 'Control Points',
    defender: 'Control Points',
  },
};

/** With hidden units, only the side on its way knows how many it has. */
const countIsHidden = (
  { fogView }: MissionState,
  { attacker }: IBattleMission,
  viewer?: Side | null,
): boolean => fogView !== undefined && viewer !== attacker;

/** The goal as `viewer` has it; without one, in words that fit both sides. */
export function missionGoal(
  state: MissionState,
  mission: IBattleMission,
  viewer?: Side,
): {
  readonly label: string;
  readonly detail: string;
  /** What the last turn decides when nothing has before. */
  readonly atLimit: string;
} {
  const role = !viewer
    ? 'neutral'
    : viewer === mission.attacker
      ? 'attacker'
      : 'defender';
  const label = LABELS[mission.kind][role];
  const who = {
    neutral: 'The attackers',
    attacker: 'You',
    defender: 'The enemy',
  }[role];
  if (mission.kind === 'control_points')
    return {
      label,
      detail:
        'Hold a point with more units within 1 hex than the enemy. Each turn, one of your own and one enemy point pay 1 victory point; all four pay 2.',
      atLimit: 'the side with more victory points wins',
    };
  if (mission.kind === 'base') {
    const turns = Object.values(state.objectives ?? {})[0]?.holdTurnsRequired;
    return {
      label,
      detail: `${who} must hold the base for ${turns} turns in a row, with more units within 1 hex than the other side.`,
      atLimit: 'whoever holds the base wins',
    };
  }
  const { needed } = exitProgress(state);
  const total = mission.exit?.unitIds.length ?? 0;
  const units = mission.kind === 'convoy' ? 'trucks' : 'units';
  const share = countIsHidden(state, mission, viewer)
    ? `${mission.exit?.percent}% of their ${units}`
    : `${needed} of ${total} ${units}`;
  return {
    label,
    detail: `${who} must take ${share} off the map over the ${mission.exit?.edge} edge.${
      mission.kind === 'breakthrough' ? ' Crippled units do not count.' : ''
    }`,
    atLimit: `the side stopping ${mission.kind === 'convoy' ? 'the convoy' : 'them'} wins`,
  };
}

/** How the mission stands, short enough for the top of a battle. A spectator
 * (`null`) reads it without "you" and "enemy". */
export function missionStanding(
  state: MissionState,
  viewer: Side | null = 'player',
): string | undefined {
  const { mission } = state;
  if (!mission) return undefined;
  if (mission.kind === 'control_points') {
    const { player, opponent } = state.victoryPoints ?? {
      player: 0,
      opponent: 0,
    };
    if (!viewer) return `Player ${player} · Opponent ${opponent}`;
    const [own, enemy] =
      viewer === 'player' ? [player, opponent] : [opponent, player];
    return `You ${own} · Enemy ${enemy}`;
  }
  if (mission.kind === 'base') {
    const base = Object.values(state.objectives ?? {})[0];
    if (!base) return undefined;
    if (base.controlSide === 'neutral') return 'Contested';
    const held = !viewer
      ? `${base.controlSide === mission.attacker ? 'Attackers' : 'Defenders'} Hold It`
      : base.controlSide === viewer
        ? 'You Hold It'
        : 'Enemy Holds It';
    return base.holdProgress > 0
      ? `${held} ${base.holdProgress}/${base.holdTurnsRequired}`
      : held;
  }
  if (countIsHidden(state, mission, viewer)) return undefined;
  const { through, needed } = exitProgress(state);
  return `${through}/${needed} Through`;
}
