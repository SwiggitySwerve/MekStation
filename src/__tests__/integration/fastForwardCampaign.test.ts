/**
 * Fast-Forward Capstone Integration Test
 *
 * The full chain on the group-1 fixture (task 5.1): `fastForwardCampaign()`
 * advances a campaign across the fixture's Monday, fights every bridged
 * scenario through the REAL API handlers and the REAL `GameEngine` (no
 * hand-built `ICombatOutcome` anywhere in this file), and the run's end
 * state is checked against all three invariant modules (`invariants/ledger
 * .ts`, `invariants/xp.ts`, `invariants/maintenance.ts`) plus the damage
 * guard (`assertSessionInflictedDamage`, wired unconditionally into the
 * runner since task 4.1). This is the test that closes the
 * continuous-chain gap for real — XP moves through 3.2's production pilot
 * attribution, never a session-unit-id-shaped fixture rig.
 *
 * `combatTeamCount: 1` (fixture default is 8) — a drift correction
 * surfaced during authoring, scoped to this file only (no fixture/production
 * touch): `getCombatTeamsForContract` attaches EVERY combat team to EVERY
 * active contract ("all teams apply to every contract for now",
 * `scenarioGenerationProcessor.ts:105-124`), and this fixture seeds exactly
 * ONE active contract — so with the fixture's default 8 PATROL teams,
 * multiple teams can independently roll a battle against the SAME contract
 * on the SAME Monday. `postBattleProcessor`'s drain loop threads the
 * updated campaign through each applied outcome in sequence
 * (`postBattleProcessor.ts`'s `working = result.campaign`), so a SECOND
 * battle against the same contract with a DIFFERING result (e.g. team A
 * wins, team B loses) legitimately flips an already-terminal contract to a
 * different terminal status (`applyContractDelta`'s `previousStatus !==
 * nextStatus` gate has no "previousStatus was non-terminal" precondition) —
 * a real double-payout, empirically reproduced against the pinned default
 * seed at `combatTeamCount: 4`. This is the SAME-DAY sibling of design R9's
 * documented multi-Monday terminal-to-terminal gap, not a flake: fixing it
 * in production (gating `applyContractDelta` on `previousStatus` being
 * non-terminal, or making contract→team assignment per-contract) is out of
 * this capstone's scope, matching R9's own disposition. `combatTeamCount: 1`
 * makes the shape structurally unreachable here (at most one battle can
 * ever target the fixture's one contract), which is also this file's own
 * lever for guaranteeing the isolated-single-fight bracket the XP
 * assertions below need — no unit is ever double-booked when team count
 * does not exceed the four-unit roster pool. Roll budget at count=1:
 * `P(zero battles) = 0.4` — non-negligible for an ARBITRARY seed (design
 * D8's "any seed" guarantee assumes the documented 8-team budget), but this
 * is a SPECIFIC pinned seed/date (`buildFastForwardFixture`'s defaults),
 * verified to bridge and fight for it; the `minScenariosBridged`/
 * `minBattles` fail-loud expectations (spec: "Fixture Expectations Fail
 * Loud") still guard against a future upstream roll-stream change silently
 * breaking that. This narrowing is sanctioned by an explicit spec delta —
 * spec.md's "Fixture Expectations Fail Loud" requirement, scenario
 * "Single-fight isolation fixtures may declare a reduced roll budget" —
 * added in a W3 review-fix pass so this deviation is not just a doc
 * comment (per that requirement's own "never silently" narrowing
 * discipline, mirroring how R9 is handled).
 *
 * @spec openspec/specs/campaign-fast-forward-api/spec.md
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { ICampaignWithBattleState } from '@/lib/campaign/processors/postBattleProcessor';
import type { ICampaignWithBridgeState } from '@/lib/campaign/processors/scenarioEncounterBridgeProcessor';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { fastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardCampaign';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import { initializeInProcessApiDatabase } from '@/lib/campaign/fastForward/inProcessApiRouter';
import {
  assertContractPayoutExactlyOnce,
  assertLedgerReconciles,
  assertSalaryPathMutualExclusion,
} from '@/lib/campaign/fastForward/invariants/ledger';
import {
  assertNoDuplicateRepairTickets,
  assertRepairsWithinMaxCaps,
} from '@/lib/campaign/fastForward/invariants/maintenance';
import {
  assertAwardsMatchParticipation,
  assertXpApplicationUnchangedByDuplicate,
  assertXpNonDecreasing,
} from '@/lib/campaign/fastForward/invariants/xp';
import { prepareCampaignUnitMaxStates } from '@/stores/campaign/campaignUnitMaxStates';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { Money } from '@/types/campaign/Money';
import { GameSide } from '@/types/gameplay';

import type { CapturedBattleOutcome } from './fastForwardTestSupport';

import {
  CANONICAL_COMBAT_SHEETS,
  createCapturingRunner,
  makeAdaptedUnit,
  resetWorld,
} from './fastForwardTestSupport';

jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));

const adaptUnitMock = adaptUnit as jest.MockedFunction<typeof adaptUnit>;

describe('fastForwardCampaign — capstone: full continuous chain, real engine combat, invariants over the end state', () => {
  it('retries pending acquisitions every seven processed days through the real fast-forward pipeline', async () => {
    const fixture = buildFastForwardFixture({
      useRoleBasedSalaries: false,
      combatTeamCount: 1,
    });
    const campaign = {
      ...fixture.campaign,
      options: {
        ...fixture.campaign.options,
        useAtBScenarios: false,
        useAcquisitionSystem: true,
      },
      shoppingList: {
        items: [
          {
            id: 'fast-forward-retry',
            partId: 'rare',
            partName: 'Rare part',
            availability: AvailabilityRating.X,
            isConsumable: false,
            quantity: 1,
            attempts: 0,
            status: 'pending' as const,
          },
        ],
      },
    };
    const report = await fastForwardCampaign(campaign, { days: 8 });
    expect(
      report.dayReports.map(
        (day) => day.campaign.shoppingList?.items[0].attempts,
      ),
    ).toEqual([1, 1, 1, 1, 1, 1, 1, 2]);
    expect(
      useCampaignStore().getState().campaign?.shoppingList?.items[0].status,
    ).toBe('pending');
  });

  beforeEach(() => {
    resetWorld();
    initializeInProcessApiDatabase();
    adaptUnitMock.mockImplementation(async (unitRef, options) =>
      makeAdaptedUnit(unitRef, options?.side ?? GameSide.Player),
    );
  });

  afterEach(() => {
    resetWorld();
    adaptUnitMock.mockReset();
  });

  it('advances N days crossing the fixture Monday, fights every bridged scenario through the real engine, and holds ledger/XP/maintenance invariants over the end state', async () => {
    expect(Object.keys(CANONICAL_COMBAT_SHEETS)).toHaveLength(4);

    const fixture = buildFastForwardFixture({
      useRoleBasedSalaries: false,
      combatTeamCount: 1,
    });
    establishFastForwardCampaign(fixture.campaign);
    const store = useCampaignStore();

    const startingBalanceCents = fixture.campaign.finances.balance.centsValue;
    // Baseline is all-zero by fixture construction (`buildFastForwardRoster`
    // seeds every counter at 0) — used both for the 2-point monotonicity
    // check below and as the "before" bracket for the isolated
    // participation check.
    const baselineRosterPilots: readonly ICampaignRosterEntry[] =
      useCampaignRosterStore.getState().pilots.map((p) => ({ ...p }));

    const captured: CapturedBattleOutcome[] = [];

    // Real construction maxima through the production writer, keyed by
    // ROSTER unitId (as the T1 red test seeds them), so the maintenance
    // invariants below run against real data, not an empty map.
    const seededMaxStates = await prepareCampaignUnitMaxStates(
      useCampaignRosterStore.getState().units,
      undefined,
    );
    if (
      !seededMaxStates ||
      useCampaignRosterStore
        .getState()
        .units.some((unit) => !seededMaxStates[unit.unitId])
    ) {
      throw new Error(
        'setup: prepareCampaignUnitMaxStates did not resolve maxima for every roster unit',
      );
    }

    const report = await fastForwardCampaign(
      { ...fixture.campaign, unitMaxStates: seededMaxStates },
      {
        days: 2,
        runBridgedScenario: createCapturingRunner(captured),
        expectations: { minScenariosBridged: 1, minBattles: 1 },
      },
    );

    // The production pipeline ran, not a fixture shortcut: bridged
    // scenarios exist and every one of them was fought and applied.
    expect(report.scenariosBridged.length).toBeGreaterThan(0);
    expect(report.battles.length).toBe(captured.length);
    expect(report.outcomesApplied).toBe(report.battles.length);

    const finalCampaign = store.getState().getCampaign();
    if (!finalCampaign) {
      throw new Error(
        'fastForwardCampaign: no campaign in the store after the run',
      );
    }
    const finalRosterUnits = useCampaignRosterStore.getState().units;
    const finalRosterPilots = useCampaignRosterStore.getState().pilots;

    // ---------------------------------------------------------------
    // Damage guard — every fought battle already passed
    // `assertSessionInflictedDamage` unconditionally inside the runner
    // (task 4.1's one-line wire-in): the run completing without
    // throwing IS that proof. Asserted again explicitly here (a
    // non-empty captured set) so a future un-wiring of the guard
    // regresses this test loudly rather than silently.
    // ---------------------------------------------------------------
    expect(captured.length).toBeGreaterThan(0);

    // ---------------------------------------------------------------
    // Ledger invariants (`invariants/ledger.ts`).
    // ---------------------------------------------------------------
    assertLedgerReconciles(
      // Money.fromCents is the exact inverse of `.centsValue` — see
      // `invariants/ledger.ts`'s own doc comment on cents-based exactness.
      Money.fromCents(startingBalanceCents),
      finalCampaign.finances.transactions,
      finalCampaign.finances.balance,
    );
    assertSalaryPathMutualExclusion(false, finalCampaign.finances.transactions);

    const processedFulfilled =
      (finalCampaign as ICampaignWithBattleState)
        .processedFulfilledContractIds ?? [];
    // Only sound under the D8 bounded-contract-window fixture (see
    // `ledger.ts`'s own doc comment) — asserted only for a contract that
    // actually reached terminal status this run.
    if (processedFulfilled.includes(fixture.contractId)) {
      assertContractPayoutExactlyOnce(
        fixture.contractId,
        finalCampaign.finances.transactions,
        processedFulfilled,
      );
    }

    // ---------------------------------------------------------------
    // XP invariants (`invariants/xp.ts`) — engine-driven, never
    // hand-built outcomes, resolved through 3.2's production pilot
    // attribution (design D9).
    // ---------------------------------------------------------------
    assertXpNonDecreasing([baselineRosterPilots, finalRosterPilots]);

    // `combatTeamCount: 1` guarantees the first (only) fought battle's
    // roster unit fought EXACTLY once this run (see module doc) — safe to
    // bracket its outcome's application in isolation.
    const firstBattle = captured[0];
    if (!firstBattle) {
      throw new Error('expected at least one captured battle outcome');
    }
    const afterDayOne = report.dayReports[0]
      ?.campaign as ICampaignWithBridgeState;
    const bridged = afterDayOne?.bridgedEncounters?.[firstBattle.scenarioId];
    const teamForceId = bridged?.playerForce?.forceId;
    const teamForce = teamForceId
      ? afterDayOne.forces.get(teamForceId)
      : undefined;
    const fightUnitId = teamForce?.unitIds[0];
    if (!fightUnitId) {
      throw new Error(
        `could not resolve the roster unit that fought scenario ${firstBattle.scenarioId}`,
      );
    }
    const resolvedPilotId = finalRosterUnits.find(
      (u) => u.unitId === fightUnitId,
    )?.pilotId;
    const resolvedPilotAfter = finalRosterPilots.find(
      (p) => p.pilotId === resolvedPilotId,
    );
    if (!resolvedPilotAfter) {
      throw new Error(
        `no roster pilot resolves for unit ${fightUnitId} (pilotId ${String(resolvedPilotId)}) after the run`,
      );
    }
    // Vault-shaped-or-real-SQLite-shaped, NEVER session-unit-id-shaped —
    // proves the fixture never rigged unitId === pilotId (spec: "no
    // fast-forward fixture or test SHALL rig roster pilot ids to
    // session-unit-id-shaped strings").
    expect(resolvedPilotId).not.toMatch(/^(player|opponent)-\d+-/);
    const zeroBaselineForFight: ICampaignRosterEntry = {
      ...resolvedPilotAfter,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
    };
    assertAwardsMatchParticipation(
      firstBattle.outcome,
      [zeroBaselineForFight],
      finalRosterPilots,
    );

    const rosterBeforeDuplicate = useCampaignRosterStore
      .getState()
      .pilots.map((p) => ({ ...p }));
    publishCombatOutcome({
      matchId: firstBattle.outcome.matchId,
      outcome: firstBattle.outcome,
    });
    await store.getState().advanceDay();
    const rosterAfterDuplicate = useCampaignRosterStore
      .getState()
      .pilots.map((p) => ({ ...p }));
    assertXpApplicationUnchangedByDuplicate(
      rosterBeforeDuplicate,
      rosterAfterDuplicate,
    );

    // ---------------------------------------------------------------
    // Maintenance invariants (`invariants/maintenance.ts`) over real
    // repair-queue/max-state data. The maxima were seeded before the run
    // by the production writer (`prepareCampaignUnitMaxStates`, keyed by
    // roster unitId), and since T1 battle damage is keyed by the same
    // roster unitId, so the queue builder diffs real state against real
    // maxima and these checks are not vacuous: the fought unit has state,
    // every state has maxima, and at least one ticket exists, all keyed
    // by roster unitId. Task 4.2's `maintenance.test.ts` keeps the
    // passing/violated-fixture coverage for the functions themselves.
    // ---------------------------------------------------------------
    const finalRepairQueue: readonly IRepairTicket[] =
      (
        finalCampaign as ICampaignWithBattleState & {
          readonly repairQueue?: readonly IRepairTicket[];
        }
      ).repairQueue ?? [];
    assertNoDuplicateRepairTickets(finalRepairQueue);
    const unitMaxStates: Readonly<Record<string, IUnitMaxState>> =
      (
        finalCampaign as ICampaignWithBattleState & {
          readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;
        }
      ).unitMaxStates ?? {};
    const unitCombatStates: Readonly<Record<string, IUnitCombatState>> =
      finalCampaign.unitCombatStates ?? {};
    const rosterUnitIds = new Set(finalRosterUnits.map((unit) => unit.unitId));
    const stateKeys = Object.keys(unitCombatStates);
    expect(stateKeys).toContain(fightUnitId);
    expect(stateKeys.filter((key) => !rosterUnitIds.has(key))).toEqual([]);
    expect(stateKeys.filter((key) => !unitMaxStates[key])).toEqual([]);
    expect(finalRepairQueue.length).toBeGreaterThan(0);
    expect(
      finalRepairQueue.filter((ticket) => !rosterUnitIds.has(ticket.unitId)),
    ).toEqual([]);
    assertRepairsWithinMaxCaps(unitCombatStates, unitMaxStates);
  });

  it('a mis-built fixture (AtB off) fails loud instead of returning a quietly-empty green run', async () => {
    const fixture = buildFastForwardFixture({
      useRoleBasedSalaries: false,
      combatTeamCount: 1,
    });
    const brokenCampaign = {
      ...fixture.campaign,
      options: { ...fixture.campaign.options, useAtBScenarios: false },
    };

    const captured: CapturedBattleOutcome[] = [];
    await expect(
      fastForwardCampaign(brokenCampaign, {
        days: 2,
        runBridgedScenario: createCapturingRunner(captured),
        expectations: { minScenariosBridged: 1 },
      }),
    ).rejects.toThrow(/minScenariosBridged: expected >= 1, got 0/);
    expect(captured).toHaveLength(0);

    // Spec: "Fixture Expectations Fail Loud" — the thrown error SHALL
    // name the battle-chance gate so a maintainer triaging this red run
    // reads it as the roll, not as a defect in the covered subsystems.
    const captured2: CapturedBattleOutcome[] = [];
    await expect(
      fastForwardCampaign(brokenCampaign, {
        days: 2,
        runBridgedScenario: createCapturingRunner(captured2),
        expectations: { minScenariosBridged: 1 },
      }),
    ).rejects.toThrow(/battle-chance gate/);
  });
});
