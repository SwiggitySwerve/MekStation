/**
 * Combat Outcome Model
 *
 * Canonical, campaign-consumable hand-off shape produced when a tactical
 * `IGameSession` completes. `ICombatOutcome` supersedes `IPostBattleReport`
 * as the persisted result of a finished match: it carries every fact the
 * campaign layer (XP awards, repair pipeline, contract resolution, pilot
 * roster updates) needs to advance state without re-deriving from the raw
 * event log.
 *
 * The after-action report sits under `report`; campaign-specific data lives
 * on the outer outcome and on the per-unit `IUnitCombatDelta` array.
 */

import type { BattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';
import type {
  CampaignCondition,
  CarriedCriticalHit,
} from '@/types/gameplay/CampaignCondition';
import type { IBombLoad } from '@/types/gameplay/GameSessionHexAttackEvents';
import type { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';
import type { UnitExitReason } from '@/utils/gameplay/unitOperability';

import type { CrewSeatStatus, PerCrewSeat } from '../pilot/MechCrewType';

/**
 * Schema version literal — bump on any breaking change to `ICombatOutcome`
 * or its child interfaces. Stored consumers compare this against
 * `COMBAT_OUTCOME_VERSION` to detect incompatible payloads (see
 * `assertCombatOutcomeCurrent`).
 */
export type CombatOutcomeVersion = 1;

/** Current schema version stamped on every freshly derived outcome. */
export const COMBAT_OUTCOME_VERSION: CombatOutcomeVersion = 1;

/**
 * Reason a tactical session ended. Mirrors the union used on
 * `IGameEndedPayload.reason` plus an explicit `WITHDRAWAL` value so a
 * retreat maps cleanly onto the campaign layer.
 */
export enum CombatEndReason {
  Destruction = 'destruction',
  Concede = 'concede',
  TurnLimit = 'turn_limit',
  ObjectiveMet = 'objective',
  Withdrawal = 'withdrawal',
  Aborted = 'aborted',
}

/**
 * High-level damage classification for a unit at end of combat. Drives
 * salvage / repair routing in the campaign processors.
 */
export enum UnitFinalStatus {
  Intact = 'intact',
  Damaged = 'damaged',
  Crippled = 'crippled',
  Destroyed = 'destroyed',
  Ejected = 'ejected',
}

/**
 * Final pilot disposition. Drives roster updates, medical queue,
 * capture / MIA handling.
 */
export enum PilotFinalStatus {
  Active = 'active',
  Wounded = 'wounded',
  Unconscious = 'unconscious',
  KIA = 'kia',
  MIA = 'mia',
  Captured = 'captured',
}

/**
 * Per-unit combat-state delta the campaign layer consumes to update
 * persisted unit state, allocate repair work, and credit damage.
 *
 * All map fields are keyed by location string ('LT', 'CT', etc.) and
 * carry the *remaining* value at the moment the session closed. A
 * caller that wants "lost armor" computes
 * `initialArmor[loc] - armorRemaining[loc]`.
 */
export interface IUnitCombatDelta {
  /** Stable unit identifier from `IGameUnit.id`. */
  readonly unitId: string;
  /** Design reference preserved from the session unit, never its instance id. */
  readonly unitRef?: string;
  /** Recorded source, when known; absence does not establish canonical origin. */
  readonly unitSource?: RosterUnitSource;
  /** Historical custom-design version, only when recorded with this outcome. */
  readonly sourceVersion?: number;
  /**
   * Vault pilot id of the session unit's pilot. `unitId` is a session-scoped
   * composite (`preBattleSessionBuilder.ts:buildSessionUnitId`), not a pilot
   * id. Absent on older outcomes and on units with no assigned pilot, where
   * readers fall back to `unitId`.
   */
  readonly pilotRef?: string | null;
  /** Side the unit fought on. */
  readonly side: GameSide;
  /** An ally the computer played (`IGameUnit.playedBy`), not the company's. */
  readonly playedBy?: 'computer';
  /**
   * A ground vehicle or VTOL, whose people roll to survive its loss. Omitted
   * for every other unit and on outcomes from before it was recorded.
   */
  readonly isVehicle?: true;
  /** True if the unit was destroyed during the session. */
  readonly destroyed: boolean;
  /**
   * How the unit left the battle without being destroyed, when it did:
   * `'ejected'` (MegaMek leaves the abandoned unit as a salvageable wreck),
   * `'retreated'` (off a map edge) or `'captured'` (a squad carried off by the
   * unit it swarmed). Omitted for a unit that stayed, so
   * outcomes without exits keep their bytes. Outcomes persisted before
   * this field existed lack it; read it through `readDeltaExitReason`,
   * which falls back to the outcome's `report.log`.
   */
  readonly exitReason?: UnitExitReason;
  /**
   * The battle ended before this unit reached it, so the unit fought nobody
   * and nobody can take it. Omitted for a unit that was on the map.
   */
  readonly neverArrived?: true;
  /** Coarse status used by salvage / repair routing. */
  readonly finalStatus: UnitFinalStatus;
  /** Armor remaining per location at end of combat. */
  readonly armorRemaining: Readonly<Record<string, number>>;
  /**
   * Internal structure remaining per location at end of combat. A limb that was
   * blown off whole keeps its armor and structure here, though it is on
   * `destroyedLocations`; results from before that say 0.
   */
  readonly internalsRemaining: Readonly<Record<string, number>>;
  /**
   * Structure per location at the start of this battle, which salvage measures
   * the loss against. Omitted for a unit that lost none and on outcomes from
   * before it was recorded.
   */
  readonly openingStructure?: Readonly<Record<string, number>>;
  /** Locations destroyed or blown off. */
  readonly destroyedLocations: readonly string[];
  /** Component IDs / names destroyed by criticals (engine, gyro, weapons, ...). */
  readonly destroyedComponents: readonly string[];
  /**
   * The condition the unit entered this battle with, copied from its recorded
   * opening. Omitted when the opening recorded none: the unit started whole.
   */
  readonly openingCondition?: CampaignCondition;
  /** Lasting critical hits taken in this battle, in order. Omitted when none. */
  readonly criticalHits?: readonly CarriedCriticalHit[];
  /**
   * Bombs this aircraft took from the campaign's stores and did not bring back:
   * dropped, or aboard when it was lost. Omitted when none.
   */
  readonly bombsUsed?: IBombLoad;
  /** Heat reading at session end (post heat phase). */
  readonly heatEnd: number;
  /** Ammo bin remaining-rounds, keyed by binId. */
  readonly ammoRemaining: Readonly<Record<string, number>>;
  /**
   * Pilot state snapshot used by the campaign roster pipeline. `killed`
   * and `finalStatus: KIA` mean the pilot reached 6 hits or the unit was
   * destroyed by a crew or pilot kill or a destroyed head, never after ejecting
   * (`isPilotKilled` in `packages/engine/src/lib/battle-session/outcome/combatOutcome.ts`).
   */
  readonly pilotState: {
    readonly conscious: boolean;
    readonly wounds: number;
    readonly killed: boolean;
    readonly finalStatus: PilotFinalStatus;
    /**
     * Each seat of a 'Mech crewed by several people, once one was not awake.
     * A `dead` seat died alone; `killed` is the whole crew.
     */
    readonly crewSeats?: PerCrewSeat<CrewSeatStatus>;
  };
  /**
   * `pilotState` as the battle left it, once a game master corrected the
   * pilot's hits or the driver of a lost vehicle rolled to survive. Both are
   * the pilot's alone, so the rest of the crew read this. Omitted otherwise.
   */
  readonly crewState?: IUnitCombatDelta['pilotState'];
}

/**
 * Top-level combat outcome. Composes the `IPostBattleReport` under
 * `report` and adds the per-unit deltas plus scenario / contract linkage.
 */
export interface ICombatOutcome {
  /** Stamped to `COMBAT_OUTCOME_VERSION` at derivation time. */
  readonly version: CombatOutcomeVersion;
  /** Match / session ID — same string as `IGameSession.id`. */
  readonly matchId: string;
  /**
   * Campaign contract this match resolved, when available. Null when
   * the session was a one-off skirmish.
   */
  readonly contractId: string | null;
  /**
   * Scenario instance this match represents, when available, else null.
   */
  readonly scenarioId: string | null;
  /** End reason normalized to the `CombatEndReason` enum. */
  readonly endReason: CombatEndReason;
  /** Composed after-action report (UI-compatible). */
  readonly report: IPostBattleReport;
  /** Per-unit campaign-facing deltas. */
  readonly unitDeltas: readonly IUnitCombatDelta[];
  /**
   * ISO-8601 WALL-CLOCK instant at which the outcome was derived. It is
   * provenance only. A campaign's date is an in-game date on a different
   * timeline (a fresh campaign starts at the wall clock and advances one day
   * per day processed; an era campaign is centuries away from it), so campaign
   * code never compares this with a campaign date. The campaign's own time for
   * an applied outcome is `IAppliedCombatOutcome.appliedOn`.
   */
  readonly capturedAt: string;
  /**
   * What the opposing designs cost new, by `unitRef`, from a server that can
   * read them. The day's salvage step values wrecks from it; absent on other
   * outcomes, which are valued from the battle value estimate.
   */
  readonly opponentNewPrices?: Readonly<Record<string, IUnitNewPrice>>;
  /**
   * Set when the browser's stored event log could not be read: `report.log` is
   * empty because the log is missing, not because nothing happened. This is the
   * stored text, kept as it was (`waitingLogs.ts`).
   */
  readonly unreadableLog?: string;
}

/**
 * An outcome as the campaign records it once applied. `ICombatOutcome` (the
 * wire, journal and replay shape) is unchanged; the campaign adds the in-game
 * day it was applied on. Optional on read: saves written before it existed have
 * no value and are stamped when they are loaded (`stampMissingAppliedOn`).
 */
export interface IAppliedCombatOutcome extends ICombatOutcome {
  /** ISO-8601 in-game instant: `campaign.currentDate` when the outcome was applied. */
  readonly appliedOn?: string;
  /**
   * T1: the launch manifest the outcome was applied with (session unit id ->
   * roster unit). Campaign-side only; absent on outcomes applied before it
   * existed unless the legacy migration resolved them.
   */
  readonly unitManifest?: BattleUnitManifest;
  /**
   * Set by a battle runner that stores the event log nowhere else
   * (fast-forward). Applying any other outcome drops `report.log`.
   */
  readonly onlyLogCopy?: true;
}

/**
 * Thrown by `assertCombatOutcomeCurrent` when a stored outcome's
 * `version` does not match `COMBAT_OUTCOME_VERSION`. Consumers SHOULD
 * route the original payload through a migration before retrying.
 */
export class UnsupportedCombatOutcomeVersionError extends Error {
  public readonly actualVersion: number;
  public readonly expectedVersion: CombatOutcomeVersion;

  constructor(actualVersion: number) {
    super(
      `Unsupported ICombatOutcome version ${actualVersion}; ` +
        `expected ${COMBAT_OUTCOME_VERSION}.`,
    );
    this.name = 'UnsupportedCombatOutcomeVersionError';
    this.actualVersion = actualVersion;
    this.expectedVersion = COMBAT_OUTCOME_VERSION;
  }
}

/**
 * Thrown by `InteractiveSession.getOutcome()` when called before the
 * session has reached `GameStatus.Completed`. Keeps the contract that
 * outcomes are only meaningful for finished matches.
 */
export class CombatNotCompleteError extends Error {
  constructor(
    message = 'Cannot derive combat outcome: session is not Completed.',
  ) {
    super(message);
    this.name = 'CombatNotCompleteError';
  }
}

/**
 * Validate that a stored outcome matches the current schema version.
 * Throws `UnsupportedCombatOutcomeVersionError` on mismatch.
 */
export function assertCombatOutcomeCurrent(outcome: {
  readonly version: number;
}): asserts outcome is ICombatOutcome {
  if (outcome.version !== COMBAT_OUTCOME_VERSION) {
    throw new UnsupportedCombatOutcomeVersionError(outcome.version);
  }
}
