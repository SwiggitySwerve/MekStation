import { exitProgress } from './battleMission';
import {
  countIsHidden,
  type MissionState,
  type Side,
} from './battleMissionText';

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
  const { through, possible, needed } = exitProgress(state);
  if (mission.kind === 'convoy' && viewer && viewer !== mission.attacker) {
    const total = mission.exit?.unitIds.length ?? 0;
    return `${total - possible}/${total - needed + 1} Destroyed`;
  }
  return `${through}/${needed} Through`;
}
