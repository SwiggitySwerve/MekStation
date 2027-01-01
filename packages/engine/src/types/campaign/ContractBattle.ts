/** A battle a contract offers the player, saved with that contract. */
import type { ISiteProfile } from '../battlefield/SiteProfile';
import type { CombatRole, IScenarioConditions } from './scenario/scenarioTypes';

/** What became of a force sent to a battle from elsewhere. */
export interface IReinforcementResult {
  /**
   * An intercepted force fights a battle of its own (`interceptedFrom`). This
   * stays its result after it wins that one and may come here after all.
   */
  readonly result: 'onTime' | 'late' | 'turnedBack' | 'intercepted';
  /** How many times as long a late force takes. */
  readonly delay?: 2 | 3;
  /** It is late because it got away from an enemy that had caught it. */
  readonly evaded?: true;
  /** Its units that were sent; they stay with this battle. */
  readonly unitIds: readonly string[];
}

/** A unit of the employer in a battle; the computer plays it. */
export interface IBattleAlly {
  readonly unitRef: string;
  /** The design's name. */
  readonly name: string;
}

/** The place of its planet a battle is fought at. */
export interface IBattleSite {
  /** As it was drawn; never drawn again from `siteNumber`. */
  readonly profile: ISiteProfile;
  /** The map number. */
  readonly seed: number;
  /** Which site of the planet it is. */
  readonly siteNumber: number;
  readonly generatorVersion: number;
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
  /** Absent on a battle offered without Planet Maps. */
  readonly site?: IBattleSite;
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
   * The employer's units on the player's side. Absent when it sends none, and
   * on a battle offered before employers sent any.
   */
  readonly allies?: readonly IBattleAlly[];
  /**
   * Only on the battle of an intercepted force: the battle it was on its way
   * to, and its units, the only ones that fight here.
   */
  readonly interceptedFrom?: {
    readonly battleId: string;
    readonly unitIds: readonly string[];
  };
  /** The encounter opened for it, and the match that decided it. */
  readonly encounterId?: string;
  readonly matchId?: string;
  /**
   * Encounters opened for it before that one, which took their place. None of
   * them can be started any more, and what was begun in one does not count.
   */
  readonly replacedEncounterIds?: readonly string[];
  /**
   * The reinforcement rolls made at its launch, by force; empty when nobody
   * was sent from elsewhere. Absent before its first launch, and on a battle
   * launched before results were kept.
   */
  readonly reinforcements?: Readonly<Record<string, IReinforcementResult>>;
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
