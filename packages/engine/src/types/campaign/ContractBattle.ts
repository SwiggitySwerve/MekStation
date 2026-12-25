/** A battle a contract offers the player, saved with that contract. */
import type { CombatRole, IScenarioConditions } from './scenario/scenarioTypes';

/** A unit of the employer in a battle; the computer plays it. */
export interface IBattleAlly {
  readonly unitRef: string;
  /** The design's name. */
  readonly name: string;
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
  /**
   * The employer's units on the player's side. Absent when it sends none, on a
   * battle offered before employers sent any, and in a co-op campaign. Read it
   * through `battleAllies`.
   */
  readonly allies?: readonly IBattleAlly[];
  /** The encounter opened for it, and the match that decided it. */
  readonly encounterId?: string;
  readonly matchId?: string;
  /** Employer's units destroyed in it; absent when none was. */
  readonly alliesLost?: number;
  /** The day it was declined or let pass. A result still replaces this. */
  readonly refusedOn?: string;
  /**
   * The player turned it down, so a result of the player's own no longer
   * counts. Absent when its week passed, and on battles refused before this.
   */
  readonly declined?: true;
}
