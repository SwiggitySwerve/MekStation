/**
 * Shared campaign fixture builder for the headless fast-forward suites.
 *
 * Why: the fast-forward suites need battles without a picked seed. The
 * fixture sets `useAtBScenarios`, starts on a Monday and fields PATROL
 * combat teams (base battle chance 60%). With 8 independent rolls the
 * estimated chance of no battle is `0.4 ** 8 ≈ 0.0655%`; the fixed seed is
 * for determinism only.
 *
 * Bounded contract window (design D8): the fixture expires on Thursday.
 * Monday's battles apply on Tuesday immediately or Wednesday with the
 * parity suite's one-day fight deferral. Expiry must fall outside that
 * window: expiring first settles the contract as SUCCESS without pay,
 * which later battles correctly preserve, so those orderings would test
 * different lifecycle events. Expiring before the following Monday also
 * keeps `getActiveContracts` from offering a second generation Monday.
 *
 * Roster seeding uses `useCampaignRosterStore.setState` (the
 * `campaignCombatLoop.test.ts` `seedRoster` precedent) with canonical
 * `unitRef`s and vault-shaped pilot ids — deliberately NEVER
 * session-unit-id-shaped strings (`${side}-${slot}-${unitRef}`), the
 * dual-id rig the fast-forward capability's XP invariants exist to catch
 * (design D9 / spec: "no fast-forward fixture or test SHALL rig roster
 * pilot ids to session-unit-id-shaped strings").
 *
 *
 * @module lib/campaign/fastForward/fastForwardFixture
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce as ICampaignForceEntity } from '@/types/campaign/Force';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ICombatTeam } from '@/types/campaign/scenario/scenarioTypes';

import { isMonday } from '@/lib/campaign/dayPipeline';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { ForceRole } from '@/types/campaign/enums/ForceRole';
import { FormationLevel } from '@/types/campaign/enums/FormationLevel';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

// =============================================================================
// Defaults
// =============================================================================

/**
 * `3025-06-13T00:00:00Z` is a verified Monday (UTC `getUTCDay() === 1`).
 * Pinned for determinism (D4) — never re-derived from wall-clock time.
 */
const DEFAULT_MONDAY_START_DATE = new Date('3025-06-13T00:00:00Z');

const DEFAULT_CAMPAIGN_ID = 'fast-forward-fixture-campaign';
const DEFAULT_CONTRACT_ID = 'fast-forward-fixture-contract';

const DEFAULT_COMBAT_TEAM_COUNT = 8;

/** Arbitrary but fixed — determinism only, never selected for a passing roll. */
const DEFAULT_RNG_SEED = 0x5eed1234;

/**
 * Canonical unit-dataset keys mirrored from
 * `campaignMissionEncounterLaunchIntegrity.test.ts`'s representative refs
 * so the fixture's roster resolves against real catalog data once group 3
 * builds combat units from it.
 */
const CANONICAL_UNIT_REFS = [
  'atlas-as7-d',
  'marauder-mad-3r',
  'hunchback-hbk-4g',
  'locust-lct-1v',
] as const;

// =============================================================================
// Types
// =============================================================================

/** Documents the seed-independent battle guarantee (design D8, task 1.3). */
export interface FastForwardRollBudget {
  /** Number of independent PATROL battle-chance rolls in the covered window. */
  readonly teamCount: number;
  /** Per-team probability of NO battle (`1 - BASE_BATTLE_CHANCE.PATROL / 100`). */
  readonly perTeamMissChance: number;
  /** `perTeamMissChance ** teamCount` — negligible-for-any-seed target. */
  readonly probabilityOfZeroBattles: number;
}

export interface FastForwardFixtureOptions {
  /** Determinism only (D4) — never selected to make battles occur. */
  readonly rngSeed?: number;
  /** MUST be a Monday (UTC) — the fixture's single covered generation day. */
  readonly mondayStartDate?: Date;
  /**
   * No default on purpose (design D8): "no silent default reliance" —
   * callers must state which salary path they intend to exercise.
   */
  readonly useRoleBasedSalaries: boolean;
  /** Sized so `probabilityOfZeroBattles` stays negligible; see module doc. */
  readonly combatTeamCount?: number;
}

export interface FastForwardFixture {
  readonly campaign: ICampaign;
  readonly contractId: string;
  /** `campaign.combatTeams[].forceId`s, in declaration order. */
  readonly combatTeamForceIds: readonly string[];
  readonly rollBudget: FastForwardRollBudget;
}

// =============================================================================
// Roster seeding
// =============================================================================

/**
 * Build the fixture's roster (pilots + roster-projection units) from the
 * canonical unit refs — canonical `unitRef`s and vault-shaped pilot ids
 * (`vault-pilot-NNN`), never session-unit-id-shaped strings. Returned
 * (not just applied to the store) so `buildCombatTeamsAndForces` can
 * reference the real roster `unitId`s when wiring `campaign.forces`.
 */
function buildFastForwardRoster(teamCount: number): {
  readonly pilots: readonly ICampaignRosterEntry[];
  readonly units: readonly IRosterUnitProjection[];
} {
  // Each team owns a different roster unit and pilot. Reusing a catalog
  // design is valid; assigning the same roster unit to two forces is not.
  const unitRefs = Array.from(
    { length: Math.max(CANONICAL_UNIT_REFS.length, teamCount) },
    (_, index) => CANONICAL_UNIT_REFS[index % CANONICAL_UNIT_REFS.length],
  );
  const pilots: ICampaignRosterEntry[] = unitRefs.map((unitRef, index) => ({
    pilotId: `vault-pilot-${String(index + 1).padStart(3, '0')}`,
    pilotName: `Fixture Pilot ${index + 1}`,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3024-01-01'),
    unitRef,
  }));

  const units: IRosterUnitProjection[] = unitRefs.map((unitRef, index) => ({
    unitId: `ff-roster-unit-${index + 1}`,
    unitRef,
    unitName: unitRef,
    pilotId: pilots[index]?.pilotId,
    chassisVariant: unitRef,
    readiness: 'Ready',
  }));

  return { pilots, units };
}

function seedFastForwardRoster(
  campaignId: string,
  roster: ReturnType<typeof buildFastForwardRoster>,
): void {
  useCampaignRosterStore.setState({
    campaignId,
    units: [...roster.units],
    pilots: [...roster.pilots],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
}

// =============================================================================
// Combat teams + forces
// =============================================================================

/**
 * Build N explicit PATROL combat teams, each backed by a resolvable
 * `campaign.forces` entry (so `buildEncounterFromScenario` marks the
 * resulting bridged encounter `Ready`, not `Draft` —
 * `buildEncounterFromScenario.ts:213-223`). Explicit `campaign.combatTeams`
 * beats FRONTLINE-only force derivation
 * (`scenarioGenerationProcessor.ts:115-124`), so these are the fixture's
 * only lever for the seed-independent battle guarantee.
 *
 * Each force's `unitIds` references a REAL roster-projection `unitId`
 * from `rosterUnits`, with one distinct roster unit per team
 * (task 3.3: the combat runner resolves "the
 * roster units assigned to a scenario's team" by intersecting a force's
 * `unitIds` against the roster store, so the two MUST share ids — a
 * synthetic placeholder id here would leave the runner with an empty
 * roster and nothing to materialize).
 */
function buildCombatTeamsAndForces(
  count: number,
  rosterUnits: readonly IRosterUnitProjection[],
): {
  // `ICampaign.forces` is typed `Map<string, IForce>` (mutable), not
  // `ReadonlyMap` — the campaign fixture owns a fresh Map instance, so
  // mutability here is safe (nothing else holds a reference).
  readonly forces: Map<string, ICampaignForceEntity>;
  readonly teams: readonly ICombatTeam[];
} {
  const forces = new Map<string, ICampaignForceEntity>();
  const teams: ICombatTeam[] = [];
  const timestamp = DEFAULT_MONDAY_START_DATE.toISOString();

  for (let index = 0; index < count; index += 1) {
    const forceId = `ff-team-force-${index + 1}`;
    const rosterUnit = rosterUnits[index];
    if (!rosterUnit) {
      throw new Error(
        `buildCombatTeamsAndForces: no roster unit for team ${index + 1}`,
      );
    }
    forces.set(forceId, {
      id: forceId,
      name: `Fixture Patrol Team ${index + 1}`,
      subForceIds: [],
      unitIds: [rosterUnit.unitId],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    teams.push({
      forceId,
      role: CombatRole.PATROL,
      battleChance: BASE_BATTLE_CHANCE[CombatRole.PATROL],
    });
  }

  return { forces, teams };
}

// =============================================================================
// Fixture builder
// =============================================================================

/**
 * Build a campaign fixture that reliably clears all three AtB
 * scenario-generation gates and seeds a matching roster. See module doc
 * for the roll-budget and bounded-contract-window rationale.
 */
export function buildFastForwardFixture(
  options: FastForwardFixtureOptions,
): FastForwardFixture {
  const rngSeed = options.rngSeed ?? DEFAULT_RNG_SEED;
  const mondayStartDate = options.mondayStartDate ?? DEFAULT_MONDAY_START_DATE;
  if (!isMonday(mondayStartDate)) {
    throw new Error(
      `buildFastForwardFixture: mondayStartDate ${mondayStartDate.toISOString()} is not a Monday (UTC) — the AtB generation Monday gate would never open.`,
    );
  }
  const combatTeamCount = options.combatTeamCount ?? DEFAULT_COMBAT_TEAM_COUNT;
  const timestamp = mondayStartDate.toISOString();

  // Roster built FIRST so combat-team forces can reference real roster
  // `unitId`s (task 3.3 — see `buildCombatTeamsAndForces`'s doc comment).
  const roster = buildFastForwardRoster(combatTeamCount);
  const { forces, teams } = buildCombatTeamsAndForces(
    combatTeamCount,
    roster.units,
  );

  // Keep expiry after both Tuesday/Wednesday outcome-application days,
  // including the one-day fight deferral, and before the next Monday.
  const contractEndDate = new Date(
    mondayStartDate.getTime() + 3 * 24 * 60 * 60 * 1000,
  ).toISOString();

  const contract = createContract({
    id: DEFAULT_CONTRACT_ID,
    name: 'Fast-Forward Fixture Patrol Contract',
    employerId: 'fixture-employer',
    targetId: 'fixture-target',
    status: MissionStatus.ACTIVE,
    endDate: contractEndDate,
  });

  const campaign: ICampaign = {
    id: DEFAULT_CAMPAIGN_ID,
    name: 'Fast-Forward Fixture Campaign',
    currentDate: mondayStartDate,
    factionId: 'mercenary',
    forces,
    rootForceId: 'ff-root-force',
    missions: new Map([[contract.id, contract]]),
    finances: { transactions: [], balance: new Money(1_000_000) },
    factionStandings: {},
    combatTeams: teams,
    options: {
      ...createDefaultCampaignOptions(),
      useAtBScenarios: true,
      useRoleBasedSalaries: options.useRoleBasedSalaries,
    },
    campaignType: CampaignType.MERCENARY,
    createdAt: timestamp,
    updatedAt: timestamp,
    unitCombatStates: {},
    rngSeed,
  };

  seedFastForwardRoster(DEFAULT_CAMPAIGN_ID, roster);

  const perTeamMissChance = 1 - BASE_BATTLE_CHANCE[CombatRole.PATROL] / 100;
  const rollBudget: FastForwardRollBudget = {
    teamCount: combatTeamCount,
    perTeamMissChance,
    probabilityOfZeroBattles: perTeamMissChance ** combatTeamCount,
  };

  return {
    campaign,
    contractId: contract.id,
    combatTeamForceIds: teams.map((team) => team.forceId),
    rollBudget,
  };
}
