/**
 * Design D9 (`add-campaign-fast-forward-api`, `campaign-combat-loop` ADDED
 * requirement "Engine-Derived Outcome Pilot Attribution"): proves
 * `applyOutcomeDeltas` resolves roster/vault pilots by `delta.pilotRef`
 * when present, falls back to `delta.unitId` when absent (byte-for-byte
 * legacy compat), skips without failing when the linkage is unresolvable,
 * and leaves kill attribution keyed on the session `unitId`.
 */
import { afterEach, describe, expect, it } from '@jest/globals';

import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import {
  applyPostBattle,
  type ICampaignWithBattleState,
} from '../postBattleProcessor';
import { outcomeFixture, unitDelta } from './planBattleOutcome.scenarios';
import {
  battleCampaign,
  battleReportRow,
  seedHeldPilot,
} from './postBattleFixtures.test-helpers';

function createTestCampaign(
  overrides: Partial<ICampaignWithBattleState> = {},
): ICampaignWithBattleState {
  return battleCampaign({
    id: 'camp-pilot-attribution',
    name: 'Pilot Attribution Test Campaign',
    ...overrides,
  });
}

/** Settings that pay 1 scenario XP and 2 more for each kill. */
const xpCampaign = (): ICampaignWithBattleState =>
  createTestCampaign({
    options: {
      ...createDefaultCampaignOptions(),
      scenarioXP: 1,
      killsForXP: 1,
      killXPAward: 2,
    },
  });

/** Engine-shaped delta: `unitId` is a session-scoped composite, never a pilot id. */
function createDelta(
  unitId: string,
  overrides: Partial<IUnitCombatDelta> = {},
): IUnitCombatDelta {
  return unitDelta(unitId, { ammoRemaining: {}, ...overrides });
}

function createOutcome(
  overrides: Parameters<typeof outcomeFixture>[0] = {},
): ICombatOutcome {
  return outcomeFixture({ matchId: 'match-pilot-attribution', ...overrides });
}

/** The after-action row of a player unit that made one kill. */
function oneKill(unitId: string, pilotId = unitId) {
  return {
    ...battleReportRow(unitId, GameSide.Player, 1, 0, 0),
    designation: `Pilot ${pilotId}`,
  };
}

function seedRosterEntry(pilotId: string): void {
  seedHeldPilot(pilotId, 'camp-pilot-attribution', { injuries: undefined });
}

function clearStores(): void {
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ pilots: [], vaultLoaded: false });
}

describe('postBattleProcessor — Engine-Derived Outcome Pilot Attribution (D9)', () => {
  afterEach(() => clearStores());

  it('resolves the roster entry via pilotRef when the session unitId differs from every roster pilot id (linkage present, engine-shaped)', () => {
    // Session-scoped composite id, per `buildSessionUnitId` —
    // deliberately NOT equal to the vault pilot id, proving the fix
    // does not depend on the dual-id rig this capability bans.
    const sessionUnitId = 'player-1-atlas-as7-d';
    const vaultPilotId = 'vault-pilot-001';
    seedRosterEntry(vaultPilotId);
    const campaign = createTestCampaign();

    const outcome = createOutcome({
      unitDeltas: [createDelta(sessionUnitId, { pilotRef: vaultPilotId })],
    });

    const { summary } = applyPostBattle(outcome, campaign, campaignDayStores);

    // Nonzero pilotsUpdated via the linkage — the D9 acceptance bar.
    expect(summary.pilotsUpdated).toEqual([vaultPilotId]);
    expect(summary.unitsUpdated).toContain(sessionUnitId);

    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === vaultPilotId);
    expect(updated?.xp).toBeGreaterThan(0);
    expect(updated?.campaignMissions).toBe(1);
  });

  it('credits nothing for an opposing unit, even one flown by a roster pilot', () => {
    const vaultPilotId = 'vault-pilot-both-sides';
    seedRosterEntry(vaultPilotId);
    const outcome = createOutcome({
      unitDeltas: [
        createDelta('player-1-atlas-as7-d', { pilotRef: vaultPilotId }),
        createDelta('opponent-1-locust-lct-1v', {
          side: GameSide.Opponent,
          pilotRef: vaultPilotId,
          destroyed: true,
          pilotState: {
            conscious: false,
            wounds: 6,
            killed: true,
            finalStatus: PilotFinalStatus.KIA,
          },
        }),
      ],
    });

    const { summary } = applyPostBattle(
      outcome,
      createTestCampaign(),
      campaignDayStores,
    );

    expect(summary.pilotsUpdated).toEqual([vaultPilotId]);
    expect(
      useCampaignRosterStore
        .getState()
        .pilots.find((p) => p.pilotId === vaultPilotId),
    ).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      campaignMissions: 1,
    });
  });

  it('keeps kill attribution keyed on the session unitId, not the resolved pilotRef', () => {
    const sessionUnitId = 'player-1-hunchback-hbk-4g';
    const vaultPilotId = 'vault-pilot-002';
    seedRosterEntry(vaultPilotId);
    const campaign = xpCampaign();

    const outcome = createOutcome({
      // The report row is keyed by the SESSION unit id, not by the pilotRef.
      units: [oneKill(sessionUnitId, vaultPilotId)],
      unitDeltas: [
        createDelta(sessionUnitId, {
          side: GameSide.Player,
          pilotRef: vaultPilotId,
        }),
      ],
    });

    const { summary } = applyPostBattle(outcome, campaign, campaignDayStores);
    expect(summary.pilotsUpdated).toEqual([vaultPilotId]);
    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === vaultPilotId);
    // 1 scenario XP + 2 kill XP (1 kill * threshold 1 * award 2) = 3.
    expect(updated?.xp).toBe(3);
    expect(updated?.campaignKills).toBe(1);
  });

  it('a roster entry with no vault pilot earns the scenario and kill XP (2.3.85 DN3)', () => {
    // A campaign-only roster entry: the vault loaded, but holds no pilot
    // with this id. Neither award reads the vault pilot (xpAwards.ts).
    const unitId = 'campaign-only-pilot';
    seedRosterEntry(unitId);
    usePilotStore.setState({ pilots: [], vaultLoaded: true });
    const campaign = xpCampaign();

    const outcome = createOutcome({
      units: [oneKill(unitId)],
      unitDeltas: [createDelta(unitId, { side: GameSide.Player })],
    });

    const { summary } = applyPostBattle(outcome, campaign, campaignDayStores);
    expect(summary.pilotsUpdated).toEqual([unitId]);
    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === unitId);
    // 1 scenario XP + 2 kill XP (1 kill * threshold 1 * award 2) = 3.
    expect(updated?.xp).toBe(3);
    expect(updated?.campaignXpEarned).toBe(3);
    expect(updated?.campaignKills).toBe(1);
  });

  it('gives a pilot killed in the battle the kill XP and no scenario XP', () => {
    const unitId = 'killed-pilot';
    seedRosterEntry(unitId);
    const campaign = xpCampaign();
    const outcome = createOutcome({
      units: [oneKill(unitId)],
      unitDeltas: [
        createDelta(unitId, {
          side: GameSide.Player,
          pilotState: {
            conscious: false,
            wounds: 6,
            killed: true,
            finalStatus: PilotFinalStatus.KIA,
          },
        }),
      ],
    });

    applyPostBattle(outcome, campaign, campaignDayStores);

    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === unitId);
    expect(updated?.status).toBe(CampaignPilotStatus.KIA);
    expect(updated?.xp).toBe(2);
    expect(updated?.campaignXpEarned).toBe(2);
  });

  // MekHQ e7adc2c6f Campaign.addKill (Campaign.java:5252-5264).
  it('gives kill XP in a lost battle, counted from the kills before it', () => {
    const unitId = 'beaten-pilot';
    seedRosterEntry(unitId);
    useCampaignRosterStore
      .getState()
      .applyPilotPatches(new Map([[unitId, { campaignKills: 1 }]]));
    const campaign = createTestCampaign({
      options: {
        ...createDefaultCampaignOptions(),
        scenarioXP: 1,
        killsForXP: 2,
        killXPAward: 5,
      },
    });
    const outcome = createOutcome({
      winner: GameSide.Opponent,
      units: [oneKill(unitId)],
      unitDeltas: [createDelta(unitId, { side: GameSide.Player })],
    });

    applyPostBattle(outcome, campaign, campaignDayStores);

    const updated = useCampaignRosterStore
      .getState()
      .pilots.find((p) => p.pilotId === unitId);
    expect(updated?.xp).toBe(6);
    expect(updated?.campaignKills).toBe(2);
  });

  it('resolves a null pilotRef the same as an absent one (falls back to unitId)', () => {
    seedRosterEntry('unit-B');
    const campaign = createTestCampaign();

    const outcome = createOutcome({
      unitDeltas: [createDelta('unit-B', { pilotRef: null })],
    });

    const { summary } = applyPostBattle(outcome, campaign, campaignDayStores);
    expect(summary.pilotsUpdated).toEqual(['unit-B']);
  });
});
