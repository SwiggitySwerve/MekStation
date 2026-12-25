import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { applySalvage } from '@/lib/campaign/processors/salvageProcessor';
import { salvageReport } from '@/lib/campaign/salvage/storedSalvage';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { VictoryConditionType } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { structureForConstruction } from '@/types/gameplay/CombatLocationHelpers';
import { logger } from '@/utils/logger';

import { campaignOutcome } from '../campaignBattle';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
  simulateSoloBattle,
} from '../soloEncounter';
import { applySoloBattle } from '../soloSettlement';
import { restart, setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();

it.each(['snapshot', 'journal'] as const)(
  'settles a %s victory once after a failed receipt and lost acknowledgement',
  async (mode) => {
    const { access, selection, pilotId, unitId, opponentId } = setupSolo(mode);
    // Under v4 alternating turns this seeded Awesome-vs-Locust duel strips the
    // Locust to 3 CT structure by turn 20 and finishes the kill on turn 24.
    const extended = getEncounterService().updateEncounter(
      selection.encounterId,
      {
        victoryConditions: [
          { type: VictoryConditionType.DestroyAll },
          { type: VictoryConditionType.TurnLimit, turnLimit: 30 },
        ],
      },
    );
    if (!extended.success) throw new Error(extended.error);
    const launch = {
      ...previewSoloEncounter(access, selection).request,
      launchId: 'settle',
    };
    const opened = await launchSoloEncounter(access, launch);
    const { id } = opened.session;
    const source = () => readSoloSource(soloDatabase(), access);
    const pilot = () => getPilotRepository().getById(pilotId)!;
    expect(() => applySoloBattle(access, id)).toThrow(/complete/);
    const final = simulateSoloBattle(access, id, opened.session.events.length);
    const outcome = campaignOutcome(final);
    expect(outcome.combat.report.winner).toBe(GameSide.Player);
    const before = source();
    const beforePilot = pilot();
    const opponent = getPilotRepository().getById(opponentId);
    const db = soloDatabase();
    db.exec(`CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON solo_battle_receipts
    BEGIN SELECT RAISE(ABORT,'interrupted receipt'); END`);
    expect(() => applySoloBattle(access, id)).toThrow(/interrupted receipt/);
    expect(source()).toEqual(before);
    expect(pilot()).toEqual(beforePilot);
    restart();
    const warning = jest.spyOn(logger, 'warn');
    const receipt = applySoloBattle(access, id);
    const pilotWarnings = warning.mock.calls.filter(([message]) =>
      String(message).includes('Unknown pilot id'),
    );
    warning.mockRestore();
    expect(pilotWarnings).toEqual([]);
    expect(receipt).toMatchObject({
      matchId: id,
      campaignId: access.campaignId,
      result: 'victory',
    });
    const applied = source();
    const { body } = applied.record;
    expect(applied.record.version).toBe(before.record.version + 1);
    expect(applied.selection).toEqual(before.selection);
    expect(body.processedBattleIds).toEqual([id]);
    expect(body.recentlyAppliedOutcomes).toHaveLength(1);
    expect(body.unitCombatStates[unitId]).toMatchObject({
      unitId,
      currentArmorPerLocation: outcome.roster[0].armorRemaining,
      currentStructurePerLocation: structureForConstruction(
        outcome.roster[0].internalsRemaining,
        body.unitMaxStates![unitId].maxStructurePerLocation,
      ),
      heatEnd: outcome.roster[0].heatEnd,
      ammoRemaining: outcome.roster[0].ammoRemaining,
      lastCombatOutcomeId: id,
    });
    expect(
      body.unitMaxStates![unitId].maxArmorPerLocation.head,
    ).toBeGreaterThan(5);
    // The record had no price; settlement reads it from the assigned design.
    expect(body.unitMaxStates![unitId].newPrice?.cBills).toBeGreaterThan(0);
    expect(body.unitPrestige).toHaveLength(1);
    expect(body.finances.transactions).toHaveLength(
      before.record.body.finances.transactions.length + 1,
    );
    expect(body.salvageAllocations![id].processed).toBe(true);
    expect(salvageReport(body, id)!.matchId).toBe(id);
    // The session names the Locust after its pilot. Only the unit label
    // changes: order, shares and every amount match unlabelled salvage.
    // The Locust is valued from its design's new price, not the estimate.
    const raw = applySalvage(
      outcome.combat,
      deserializeCampaignBody(before.record.body),
      undefined,
      { 'locust-lct-1v': { cBills: 1_512_400, priceGroup: 'mech' } },
    ).campaign;
    expect(
      salvageReport(body, id)!.candidates.find((c) => c.source === 'unit')
        ?.originalValue,
    ).toBe(1_512_400);
    const named = (candidates: readonly ISalvageCandidate[]) =>
      candidates.map((c) =>
        c.source === 'unit' ? { ...c, designation: 'Locust LCT-1V' } : c,
      );
    const rawReport = salvageReport(raw, id)!;
    const rawAllocation = raw.salvageAllocations![id];
    expect(
      rawReport.candidates.filter((c) => c.source === 'unit'),
    ).toHaveLength(1);
    expect(
      final.session.units.find((u) => u.side !== GameSide.Player),
    ).toMatchObject({ name: 'Derek', unitRef: 'locust-lct-1v' });
    expect(salvageReport(body, id)!).toEqual({
      ...rawReport,
      candidates: named(rawReport.candidates),
    });
    expect(body.salvageAllocations![id]).toEqual({
      ...rawAllocation,
      pool: {
        ...rawAllocation.pool,
        candidates: named(rawAllocation.pool.candidates),
      },
      mercenaryAward: {
        ...rawAllocation.mercenaryAward,
        candidates: named(rawAllocation.mercenaryAward.candidates),
      },
      employerAward: {
        ...rawAllocation.employerAward,
        candidates: named(rawAllocation.employerAward.candidates),
      },
    });
    expect(receipt.salvageValue).toBe(rawReport.totalValueMercenary);
    expect(body.repairQueue?.some((ticket) => ticket.unitId === unitId)).toBe(
      true,
    );
    expect(body.rosterProjection!.missions[0]).toMatchObject({
      gameSessionId: id,
      result: 'victory',
      deployedUnitIds: [unitId],
    });
    const entry = body.rosterProjection!.pilots[0];
    expect(entry).toMatchObject({
      pilotId,
      campaignMissions: 1,
      wounds: outcome.roster[0].pilotState.wounds,
    });
    expect(entry.xp).toBeGreaterThan(0);
    const credited = pilot();
    expect(
      credited.battleRecords?.filter((record) => record.matchId === id),
    ).toHaveLength(1);
    expect(getPilotRepository().getById(opponentId)).toEqual(opponent);
    if (applied.head.kind === 'head' && before.head.kind === 'head') {
      expect(applied.head.revision).toBe(before.head.revision + 1);
      expect(applied.journalState?.rosterUnits[unitId].status).toBe('damaged');
      expect(applied.journalState?.balance).toBe(body.finances.balance);
    }
    restart();
    expect(() =>
      applySoloBattle({ ...access, credential: '0'.repeat(64) }, id),
    ).toThrow(/owner/);
    expect(applySoloBattle(access, id)).toEqual(receipt);
    expect(source()).toEqual(applied);
    expect(pilot()).toEqual(credited);
    expect(loadSoloBattle(access, id)).toEqual(final);
  },
);

it('does not charge pre-existing wounds again on a concession without injury', async () => {
  const { access, selection, pilotId } = setupSolo('snapshot');
  soloDatabase()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload,'$.body.options.autoAwardConfig',json(?),'$.body.options.automaticAwards',json('true')) WHERE id=?",
    )
    .run(JSON.stringify(createDefaultAutoAwardConfig()), access.campaignId);
  const { session } = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'concede',
  });
  commitSoloAction(access, session.id, session.events.length, {
    kind: 'Concede',
    side: GameSide.Player,
  });
  const receipt = applySoloBattle(access, session.id);
  expect(receipt.result).toBe('defeat');
  // The receipt names the awards, for the message on screen.
  expect(receipt.awards).toContainEqual({
    awardId: 'campaign-initiate',
    personName: getPilotRepository().getById(pilotId)!.name,
  });
  const { record } = readSoloSource(soloDatabase(), access);
  expect(record.body.rosterProjection!.pilots[0]).toMatchObject({
    wounds: 2,
    recoveryTime: 0,
    campaignMissions: 1,
  });
  expect(record.body.rosterProjection!.missions[0].result).toBe('defeat');
  restart();
  applySoloBattle(access, session.id);
  expect(getPilotRepository().getById(pilotId)?.awards).toContainEqual(
    expect.objectContaining({ awardId: 'campaign-initiate', timesEarned: 1 }),
  );
});
