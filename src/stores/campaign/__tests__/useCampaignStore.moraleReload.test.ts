/**
 * Company morale survives a real save and reload of the campaign store.
 *
 * App-design rule (Root ruling for K-M4, not MekHQ parity): paid costs score
 * 0, so a solvent company does not climb, and a victory counts once. The day
 * pipeline here is the real one the store runs, with the roster store seeded
 * so the daily-costs processor really charges salaries each day.
 */
import { toast } from '@/components/shared/Toast';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { resetEventStore } from '@/lib/events/EventStoreService';
import { loadStarMap } from '@/lib/starmap/starMap';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums';
import { Money } from '@/types/campaign/Money';
import { MoraleState } from '@/types/campaign/Prestige';
import {
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { resetSequence } from '@/utils/events/eventFactory';

import { battleWithoutUnits } from './battleWithoutUnits.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeAll(loadStarMap);

// A fixed in-game date; each test stamps its outcome from it.
const START = new Date('3025-02-01T00:00:00.000Z');
// All three pilots pass February 1 turnover. A desertion would lower morale
// independently of pay or victory.
const NO_DEPARTURES_SEED = 42;
const CAPTURED_BEFORE_START = new Date(START.getTime() - 60 * 60 * 1000);

function winningOutcome(matchId: string): ICombatOutcome {
  return battleWithoutUnits(
    matchId,
    {
      scenarioId: null,
      endReason: CombatEndReason.Destruction,
      capturedAt: CAPTURED_BEFORE_START.toISOString(),
    },
    { reason: 'destruction', turnCount: 3 },
  );
}

function seedPilots(): void {
  useCampaignRosterStore.getState().reset();
  useCampaignRosterStore.setState({
    pilots: ['p1', 'p2', 'p3'].map((id) => ({
      pilotId: id,
      pilotName: id,
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      hireDate: new Date('3020-01-01T00:00:00.000Z'),
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
    })),
  });
}

beforeEach(() => {
  jest.mocked(toast).mockClear();
  localStorage.clear();
  resetEventStore();
  resetSequence(0);
  _resetDayPipeline();
  _resetBuiltinRegistration();
  seedPilots();
  usePilotStore.setState({ vaultLoaded: true });
});

afterEach(() => {
  useCampaignRosterStore.getState().reset();
});

function advance(store: ReturnType<typeof createCampaignStore>, days: number) {
  for (let day = 0; day < days; day++) {
    const report = store.getState().advanceDay();
    expect(report).not.toBeNull();
  }
}

describe('company morale across a real campaign save and reload', () => {
  it('does not drift on solvent paid days, before or after a reload', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Solvent', 'mercenary');
    store.getState().updateCampaign({
      currentDate: START,
      rngSeed: NO_DEPARTURES_SEED,
      finances: { transactions: [], balance: new Money(50_000_000) },
    });
    const before = store.getState().campaign!.finances.balance.amount;

    advance(store, 10);

    // The costs are really being paid out of the treasury.
    expect(store.getState().campaign!.finances.balance.amount).toBeLessThan(
      before,
    );
    expect(store.getState().campaign!.moraleState ?? MoraleState.Steady).toBe(
      MoraleState.Steady,
    );

    const reloaded = createCampaignStore();
    advance(reloaded, 10);

    expect(
      reloaded.getState().campaign!.moraleState ?? MoraleState.Steady,
    ).toBe(MoraleState.Steady);
    expect(reloaded.getState().campaign!.moraleTransitions ?? []).toEqual([]);
  });

  it('counts one victory once, including across a reload', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('One win', 'mercenary');
    store.getState().updateCampaign({
      currentDate: START,
      rngSeed: NO_DEPARTURES_SEED,
      finances: { transactions: [], balance: new Money(50_000_000) },
    });
    store.getState().enqueueOutcome(winningOutcome('match-reload-win'));

    advance(store, 3);
    expect(store.getState().campaign!.moraleState).toBe(MoraleState.High);
    expect(store.getState().campaign!.moraleCountedMatchIds).toEqual([
      'match-reload-win',
    ]);

    const reloaded = createCampaignStore();
    expect(reloaded.getState().campaign!.moraleState).toBe(MoraleState.High);
    expect(reloaded.getState().campaign!.moraleCountedMatchIds).toEqual([
      'match-reload-win',
    ]);

    advance(reloaded, 10);

    expect(reloaded.getState().campaign!.moraleState).toBe(MoraleState.High);
    expect(reloaded.getState().campaign!.moraleTransitions).toHaveLength(1);
  });

  it('lowers morale one step on a day pay is missed, and the reload keeps it', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Broke', 'mercenary');
    store.getState().updateCampaign({
      currentDate: START,
      rngSeed: NO_DEPARTURES_SEED,
      finances: { transactions: [], balance: new Money(100) },
    });

    advance(store, 1);
    expect(store.getState().campaign!.moraleState).toBe(MoraleState.Unhappy);

    const reloaded = createCampaignStore();
    expect(reloaded.getState().campaign!.moraleState).toBe(MoraleState.Unhappy);
  });
});
