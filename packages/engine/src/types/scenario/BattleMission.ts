/**
 * What a battle is fought over when it is more than the enemy force: a base,
 * a way through, a convoy or points that pay each turn. The rule that judges it
 * is `utils/gameplay/objectives/battleMission.ts`.
 */
import type { ObjectiveSide } from './ScenarioObjectives';

/** Every mission sets one side against one other. */
export type MissionSide = Exclude<ObjectiveSide, 'neutral'>;

export const BATTLE_MISSION_KINDS = [
  'base',
  'breakthrough',
  'convoy',
  'control_points',
] as const;

export type BattleMissionKind = (typeof BATTLE_MISSION_KINDS)[number];

/** The kinds a battle can record without naming units. */
export const ENCOUNTER_MISSION_KINDS = [
  'base',
  'breakthrough',
  'convoy',
  'control_points',
] as const satisfies readonly BattleMissionKind[];

/** A mission an encounter, a contract battle or a match can have. */
export interface EncounterMission {
  readonly kind: (typeof ENCOUNTER_MISSION_KINDS)[number];
  /** Who takes the base, breaks through or brings the convoy across. */
  readonly attacker: MissionSide;
}

/** What a battle setup asks for. */
export interface IBattleMissionSetting {
  readonly kind: BattleMissionKind;
  /** Who takes the base, breaks through or brings the convoy across. */
  readonly attacker: MissionSide;
  /**
   * The units that are the convoy, of which 66% must get through. Absent for a
   * convoy to interdict: the trucks among the attacker's units, of which the
   * defender must destroy 75%.
   */
  readonly convoy?: readonly string[];
}

/** The way out a breakthrough or convoy needs, and who has to take it. */
export interface IBattleMissionExit {
  readonly edge: 'north' | 'south';
  /** Share of `unitIds` that must leave over the edge. */
  readonly percent: number;
  readonly unitIds: readonly string[];
}

/** The mission as the opening of a battle records it. */
export interface IBattleMission {
  readonly kind: BattleMissionKind;
  readonly attacker: MissionSide;
  readonly exit?: IBattleMissionExit;
}
