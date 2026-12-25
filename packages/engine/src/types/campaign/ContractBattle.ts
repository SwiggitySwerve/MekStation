/** A battle a contract offers the player, saved with that contract. */
import type { CombatRole, IScenarioConditions } from './scenario/scenarioTypes';

/** What became of a force sent to a battle from elsewhere. */
export interface IReinforcementResult {
  readonly result: 'onTime' | 'late' | 'turnedBack';
  /** How many times as long a late force takes. */
  readonly delay?: 2 | 3;
  /** Its units that were sent; they stay with this battle. */
  readonly unitIds: readonly string[];
}

export interface IContractBattle {
  /** The scenario id; a repeated day offers the same battle, not a second. */
  readonly id: string;
  /** The force that met the enemy, and what it was assigned to do. */
  readonly forceId: string;
  readonly role: CombatRole;
  /** The faction on the other side. */
  readonly enemy: string;
  readonly scenarioType: string;
  /**
   * Whether the player attacks. Absent on battles offered before missions were
   * fought; those keep the goal they were offered with.
   */
  readonly isAttacker?: boolean;
  readonly conditions: IScenarioConditions;
  /** Enemy Battle Value as a percentage of the units the player sends. */
  readonly strengthPercent: number;
  /** First and last campaign day it can be fought, `YYYY-MM-DD`. */
  readonly offeredOn: string;
  readonly dueOn: string;
  /**
   * Whether refusing it counts against the contract, by its command rights.
   * Absent on a battle offered without such rights; refusing that one counts.
   */
  readonly turningPoint?: boolean;
  /** The encounter opened for it, and the match that decided it. */
  readonly encounterId?: string;
  readonly matchId?: string;
  /**
   * The reinforcement rolls made at its launch, by force; empty when nobody
   * was sent from elsewhere. Absent before its first launch, and on a battle
   * launched before results were kept.
   */
  readonly reinforcements?: Readonly<Record<string, IReinforcementResult>>;
  /** The day it was declined or let pass. A result still replaces this. */
  readonly refusedOn?: string;
}
