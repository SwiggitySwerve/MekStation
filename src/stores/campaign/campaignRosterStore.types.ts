/**
 * Campaign Roster Store — Type Definitions
 *
 * Extracted from `useCampaignRosterStore.ts` as part of a behavior-preserving
 * decomposition: the store module was over the 600-LOC critical threshold, so
 * the type surface (store state shape, action contract, and the public
 * payload/record interfaces) lives here as a co-located sibling. The store
 * module re-exports the public names (`UnitReadiness`, `ICampaignMissionRecord`,
 * `CampaignRosterStore`) so all existing importers keep
 * working unchanged.
 *
 * @see ./useCampaignRosterStore.ts
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { BattleResult } from '@/types/gameplay/BattleResult';

/** Readiness status for dashboard display */
export type UnitReadiness = 'Ready' | 'Damaged' | 'Destroyed';

/** Mission outcome record */
export interface ICampaignMissionRecord {
  readonly id: string;
  readonly missionNumber: number;
  readonly name: string;
  readonly result: BattleResult | 'pending';
  readonly encounterId?: string;
  readonly gameSessionId?: string;
  readonly campaignId: string;
  readonly deployedUnitIds: readonly string[];
  readonly completedAt?: string;
  readonly turnsPlayed?: number;
}

/** Reactive state slice held by the campaign roster store. */
export interface CampaignRosterState {
  /** Campaign ID this roster belongs to */
  campaignId: string | null;

  /**
   * Roster projection list — display identity + cached readiness.
   * Damage data lives on `ICampaign.unitCombatStates[unitId]`, NOT here.
   */
  units: IRosterUnitProjection[];

  /** Pilot roster for the campaign */
  pilots: ICampaignRosterEntry[];

  /** Mission history */
  missions: ICampaignMissionRecord[];

  /** Current active mission (if any) */
  activeMissionId: string | null;

  /** Mission counter */
  missionCount: number;
}

/** Action contract exposed by the campaign roster store. */
export interface CampaignRosterActions {
  /** Initialize roster for a campaign */
  initRoster: (campaignId: string) => void;

  /** Add a unit to the roster */
  addUnit: (unit: IRosterUnitProjection) => void;

  /** Replace a bound roster atomically; refuse wrong campaigns or duplicate ids. */
  replaceUnitsForCampaign: (
    campaignId: string | null,
    units: IRosterUnitProjection[],
  ) => boolean;

  /**
   * Replace the pilots atomically; refuse wrong campaigns or duplicate ids.
   * The day-advance rollback's restore, guarded like replaceUnitsForCampaign.
   */
  replacePilotsForCampaign: (
    campaignId: string | null,
    pilots: ICampaignRosterEntry[],
  ) => boolean;

  /** Remove a unit from the roster */
  removeUnit: (unitId: string) => void;

  /** Add a pilot to the roster */
  addPilot: (pilot: ICampaignRosterEntry) => void;

  /** Remove a pilot from the roster */
  removePilot: (pilotId: string) => void;

  /**
   * Apply per-pilot patches in a single setState. Each entry in `patches`
   * maps `pilotId` to a partial `ICampaignRosterEntry` that gets shallow-
   * merged into the existing entry. Unknown ids are ignored.
   *
   * Day-pipeline processors call this once per phase to commit their
   * accumulated mutations (wound progression, status transitions, XP
   * awards, departure flags) without requiring direct setState access.
   */
  applyPilotPatches: (
    patches: ReadonlyMap<string, Partial<ICampaignRosterEntry>>,
  ) => void;

  /** Seat a pilot in a unit; they leave any unit they had. */
  assignPilot: (unitId: string, pilotId: string) => void;

  /** Add a person to a vehicle's crew; they leave any unit they had. */
  joinCrew: (unitId: string, pilotId: string) => void;

  /** Take a pilot out of their unit. */
  unassignPilot: (pilotId: string) => void;

  /** Get unit readiness status */
  getUnitReadiness: (unitId: string) => UnitReadiness;

  /**
   * Get all units with condition derived from current campaign facts.
   * Returned shape matches `IRosterUnitProjection` (which itself carries
   * `readiness`) — preserved as a separate accessor for legacy callers
   * that explicitly typed the field as `Array<... & { readiness }>`.
   */
  getUnitsWithReadiness: () => IRosterUnitProjection[];

  /** Get units with no deployment blockers */
  getDeployableUnits: () => IRosterUnitProjection[];

  /** Create a new mission record */
  createMission: (
    name: string,
    deployedUnitIds: string[],
    encounterId?: string,
    missionId?: string,
  ) => string;

  /** Record mission outcome */
  completeMission: (
    missionId: string,
    result: BattleResult,
    gameSessionId?: string,
    turnsPlayed?: number,
  ) => void;

  /** Get mission history */
  getMissionHistory: () => ICampaignMissionRecord[];

  /** Get the active mission */
  getActiveMission: () => ICampaignMissionRecord | null;

  /** Set active mission ID (when navigating to battle) */
  setActiveMission: (missionId: string | null) => void;

  /** Reset roster state */
  reset: () => void;
}

/** Full campaign roster store type — reactive state plus actions. */
export type CampaignRosterStore = CampaignRosterState & CampaignRosterActions;
