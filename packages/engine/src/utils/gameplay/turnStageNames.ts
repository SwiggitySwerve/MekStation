// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import { GamePhase } from '@/types/gameplay';

/**
 * The one table of player-facing turn-strip phase names. The local and
 * hosted turn strips (`turnStage`) and the hosted finalized notice read the
 * same names from here, so a rename shows up on every surface at once.
 * Context qualifiers such as "Early melee" stay with the caller that knows
 * the context.
 */
export const TURN_STAGE_NAMES: Readonly<Record<GamePhase, string>> = {
  [GamePhase.Initiative]: 'Initiative',
  [GamePhase.Movement]: 'Movement',
  [GamePhase.WeaponAttack]: 'Shooting',
  [GamePhase.PhysicalAttack]: 'Melee',
  [GamePhase.Heat]: 'Heat',
  [GamePhase.End]: 'End of turn',
};
