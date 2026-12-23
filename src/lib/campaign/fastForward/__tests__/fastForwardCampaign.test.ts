/**
 * `fastForwardCampaign` — proves the day-loop driver actually drives the
 * store's registered-pipeline `advanceDay` action (never
 * `dayAdvancement.ts`'s registry-free fallback, task 2.2's grep gate),
 * detects newly bridged scenarios via `campaign.bridgedScenarioIds`
 * (the only field `scenarioEncounterBridgeProcessor` writes), hands them
 * to an injected battle-runner stub (group 3 doesn't exist yet), drains
 * `pendingBattleOutcomes` before returning (design D5 rule 2), and fails
 * loud on a declared expectation miss instead of returning a quietly
 * empty "green" run.
 *
 * @spec openspec/specs/campaign-fast-forward-api/spec.md
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { FastForwardBattleRunner } from '@/lib/campaign/fastForward/fastForwardBattleRunner';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { liveCampaignStores } from '@/__tests__/integration/fastForwardCampaignStores';
import {
  _resetCombatOutcomeBus,
  publishCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { _resetContractFulfilledBus } from '@/lib/campaign/contractFulfillmentBus';
import {
  _resetDayPipeline,
  DayPhase,
  getDayPipeline,
} from '@/lib/campaign/dayPipeline';
import { establishFastForwardCampaign } from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { createFastForwardCombatRunner } from '@/lib/campaign/fastForward/fastForwardCombatRunner';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import {
  _resetBuiltinRegistration,
  registerBuiltinProcessors,
} from '@/lib/campaign/processors';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { fastForwardCampaign } from '../fastForwardCampaign';
import { buildFastForwardFixture } from '../fastForwardFixture';

interface BridgeCampaignView {
  readonly bridgedEncounters?: Readonly<Record<string, unknown>>;
  readonly bridgedScenarioIds?: readonly string[];
}

function resetWorld(): void {
  resetCampaignStore();
  // The campaign store persists to localStorage and a fresh store rehydrates
  // from it. Without this a previous test's pending outcome settles the next
  // test's fixture contract before scenario generation runs.
  localStorage.clear();
  _resetCombatOutcomeBus();
  _resetContractFulfilledBus();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.getState().reset();
}

/**
 * Build a minimal, always-appliable `ICombatOutcome` for the driver's
 * battle-runner stub. `unitDeltas: []` is deliberate — this test exercises
 * the DRIVER's day-loop/drain machinery, not pilot-attribution correctness
 * (that is group 3's D9 fix + the group 5 capstone); an empty delta list
 * still exercises the full publish -> enqueue -> drain -> processedBattleIds
 * path because `postBattleProcessor` marks a match processed unconditionally.
 */
function makeStubOutcome(opts: {
  matchId: string;
  contractId: string;
  scenarioId: string;
}): ICombatOutcome {
  const report: IPostBattleReport = {
    version: 1,
    matchId: opts.matchId,
    winner: GameSide.Player,
    reason: 'destruction',
    turnCount: 3,
    units: [],
    mvpUnitId: null,
    log: [],
  };
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId: opts.matchId,
    contractId: opts.contractId,
    scenarioId: opts.scenarioId,
    endReason: CombatEndReason.Destruction,
    report,
    unitDeltas: [],
    capturedAt: '3025-06-13T12:00:00Z',
  };
}

// Module-level (never reset per-test): `useCampaignStore`'s `persist`
// middleware rehydrates from jsdom `localStorage` on every fresh singleton
// construction, and `enqueueCampaignOutcome` dedups on `processedBattleIds`
// (`useCampaignStore.outcomes.ts:50`) — a per-test-scoped counter would
// mint the SAME `matchId` string in a later test, get silently skipped as
// an already-processed duplicate, and produce a false green. Matching
// production's real guarantee (`IGameSession.id` is globally unique) keeps
// this stub honest across the whole file.
let stubMatchCounter = 0;

/** A battle-runner stub that publishes a real outcome through the production bus. */
function publishingRunnerStub(): FastForwardBattleRunner {
  return (handoff) => {
    stubMatchCounter += 1;
    const matchId = `ff-stub-match-${stubMatchCounter}`;
    publishCombatOutcome({
      matchId,
      outcome: makeStubOutcome({
        matchId,
        contractId: handoff.contractId,
        scenarioId: handoff.scenarioId,
      }),
    });
    return { matchId, seed: `stub-seed-${stubMatchCounter}` };
  };
}

function bridgedEncountersOf(campaign: ICampaign): BridgeCampaignView {
  return campaign as unknown as BridgeCampaignView;
}

describe('fastForwardCampaign', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('rejects a negative day count', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    await expect(
      fastForwardCampaign(fixture.campaign, { days: -1 }),
    ).rejects.toThrow(/non-negative integer/);
  });

  it('drives the registered pipeline over an 8-day run crossing the fixture Monday and reports every bridged scenario', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });

    const report = await fastForwardCampaign(fixture.campaign, {
      days: 8,
      expectations: { minScenariosBridged: 1 },
    });

    expect(report.daysAdvanced).toBe(8);
    // No runner injected -> no outcome is ever published -> nothing to
    // drain.
    expect(report.drainDays).toBe(0);
    expect(report.dayReports).toHaveLength(8);
    expect(report.battles).toEqual([]);
    expect(report.outcomesApplied).toBe(0);
    expect(report.scenariosBridged.length).toBeGreaterThan(0);

    // Prove the entries came from the REAL registered pipeline: the only
    // writer of `bridgedEncounters`/`bridgedScenarioIds` is
    // `scenarioEncounterBridgeProcessor`, and the store's own campaign
    // state (not just the returned report) carries them.
    const storeCampaign = useCampaignStore().getState().getCampaign();
    expect(storeCampaign).not.toBeNull();
    const bridged = bridgedEncountersOf(storeCampaign as ICampaign);
    for (const scenarioId of report.scenariosBridged) {
      expect(bridged.bridgedEncounters?.[scenarioId]).toBeDefined();
      expect(bridged.bridgedScenarioIds).toContain(scenarioId);
    }
  });

  it('fails loud when a day processor throws, instead of skipping it and advancing (T6)', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    registerBuiltinProcessors(campaignDayStores);
    const calls: string[] = [];
    getDayPipeline().register({
      id: 't6-throws',
      phase: DayPhase.EVENTS,
      displayName: 'T6 throws',
      process(_campaign, date) {
        calls.push(date.toISOString());
        throw new Error('t6 processor exploded');
      },
    });

    await expect(
      fastForwardCampaign(fixture.campaign, { days: 3 }),
    ).rejects.toThrow(/advanceDay\(\) returned null/);

    // The run stopped at the first day; that day was not committed.
    expect(calls).toHaveLength(1);
    const storeCampaign = useCampaignStore().getState().getCampaign();
    expect(storeCampaign?.currentDate.toISOString()).toBe(
      fixture.campaign.currentDate.toISOString(),
    );
  });

  describe('run-wide launch head (umbrella 10.3)', () => {
    // The runner drives the REAL in-process handlers, which need the
    // database this suite does not otherwise stand up.
    beforeEach(() => {
      initializeInProcessApiDatabase();
    });

    const HEAD = {
      kind: 'head',
      branchId: 'root',
      revision: 1,
      effectiveGeneration: 1,
    };

    /** Answers the head read; everything else is not its business. */
    function headFetch(body: unknown, status = 200) {
      return jest.fn(async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
      })) as unknown as typeof fetch;
    }

    it('refuses the whole run before any battle when the head is stale', async () => {
      const fixture = buildFastForwardFixture({
        useRoleBasedSalaries: false,
      });
      establishFastForwardCampaign(fixture.campaign);
      const battles: string[] = [];
      // The head read succeeds; the AUTHORITY refuses. The run must
      // stop at the first battle rather than fielding a stale one.
      const runner = createFastForwardCombatRunner({
        stores: liveCampaignStores,
        fetchImpl: (async (input: unknown, init?: RequestInit) => {
          const url = String(input);
          if (url.endsWith('/launch-authority')) {
            return {
              ok: false,
              status: 409,
              json: async () => ({
                kind: 'refused',
                code: 'STALE_REVISION',
                reason: 'launch head is stale',
                activeHead: {
                  branchId: 'root',
                  revision: 9,
                  effectiveGeneration: 1,
                },
                resyncAction: 'resync-to-active-head',
              }),
            } as Response;
          }
          battles.push(url);
          return createInProcessApiFetch()(input as RequestInfo, init);
        }) as unknown as typeof fetch,
      });

      await expect(
        fastForwardCampaign(fixture.campaign, {
          days: 1,
          runBridgedScenario: runner,
          launchHeadFetch: headFetch(HEAD),
          expectations: { minScenariosBridged: 1 },
        }),
      ).rejects.toThrow(/STALE_REVISION/);

      // Nothing was built for a run that was never entitled to launch.
      expect(battles.filter((url) => url.startsWith('/api/forces'))).toEqual(
        [],
      );
    });

    it('refuses to run ungated when the head cannot be read', async () => {
      const fixture = buildFastForwardFixture({
        useRoleBasedSalaries: false,
      });

      // An outage must not quietly become a run that launches against
      // whatever it likes.
      await expect(
        fastForwardCampaign(fixture.campaign, {
          days: 1,
          runBridgedScenario: createFastForwardCombatRunner({
            stores: liveCampaignStores,
          }),
          launchHeadFetch: headFetch({ error: 'boom' }, 500),
        }),
      ).rejects.toThrow(/launch head unavailable/);
    });
  });
  it('throws on a declared expectation miss instead of returning a quietly-empty green run', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    // Same fixture, AtB gate closed — scenario generation can never fire.
    const closedGateCampaign: ICampaign = {
      ...fixture.campaign,
      options: { ...fixture.campaign.options, useAtBScenarios: false },
    };

    await expect(
      fastForwardCampaign(closedGateCampaign, {
        days: 8,
        expectations: { minScenariosBridged: 1 },
      }),
    ).rejects.toThrow(/minScenariosBridged: expected >= 1, got 0/);
    // Spec: "Fixture Expectations Fail Loud" — the thrown error SHALL
    // name the battle-chance gate, not just the bare count mismatch, so
    // a red run is never misread as a defect in the covered subsystems.
    await expect(
      fastForwardCampaign(closedGateCampaign, {
        days: 8,
        expectations: { minScenariosBridged: 1 },
      }),
    ).rejects.toThrow(/battle-chance gate/);
  });

  it('hands every newly bridged scenario to the injected runner, publishes through the real bus, and drains the outcome via extra drain day(s)', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const runner = publishingRunnerStub();

    // Exactly one scheduled day (the fixture's own Monday) — any drain
    // work MUST come from the driver's drain-day loop, not from
    // scheduled days that would have drained it anyway.
    const report = await fastForwardCampaign(fixture.campaign, {
      days: 1,
      runBridgedScenario: runner,
      expectations: { minScenariosBridged: 1, minBattles: 1 },
    });

    expect(report.daysAdvanced).toBe(1);
    expect(report.scenariosBridged.length).toBeGreaterThan(0);
    expect(report.battles).toHaveLength(report.scenariosBridged.length);
    for (const battle of report.battles) {
      expect(report.scenariosBridged).toContain(battle.scenarioId);
      expect(battle.matchId).toMatch(/^ff-stub-match-\d+$/);
    }

    // Design D5 rule 2: the outcome(s) published on the scheduled day
    // apply only on the FOLLOWING day, so at least one drain day was
    // required — and dayReports covers scheduled + drain days exactly.
    expect(report.drainDays).toBeGreaterThan(0);
    expect(report.dayReports).toHaveLength(
      report.daysAdvanced + report.drainDays,
    );

    // R2 capstone-shape assertion, exercised here at group-2 scope:
    // every recorded battle's outcome was actually applied.
    expect(report.outcomesApplied).toBe(report.battles.length);
    expect(useCampaignStore().getState().getPendingOutcomeCount()).toBe(0);
  });

  it('fails loud instead of looping forever when an outcome never drains within maxDrainDays', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const runner = publishingRunnerStub();

    await expect(
      fastForwardCampaign(fixture.campaign, {
        days: 1,
        runBridgedScenario: runner,
        maxDrainDays: 0,
      }),
    ).rejects.toThrow(/still pending after 0 drain day\(s\)/);
  });

  it('skips a bridged scenario without recording a battle when the runner returns null', async () => {
    const fixture = buildFastForwardFixture({ useRoleBasedSalaries: false });
    const skipAll: FastForwardBattleRunner = () => null;

    const report = await fastForwardCampaign(fixture.campaign, {
      days: 8,
      runBridgedScenario: skipAll,
    });

    expect(report.scenariosBridged.length).toBeGreaterThan(0);
    expect(report.battles).toEqual([]);
    expect(report.outcomesApplied).toBe(0);
    expect(report.drainDays).toBe(0);
  });
});
