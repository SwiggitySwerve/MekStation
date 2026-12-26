import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import {
  advanceSoloBattle,
  readSoloBattle,
} from '@/services/campaignPersistence/SoloBattleStore';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { GameSide } from '@/types/gameplay';

import { resolveCampaignAction, saveCampaignBattle } from '../campaignBattle';
import {
  launchSoloEncounter,
  loadSoloBattle,
  commitSoloAction,
  previewSoloEncounter,
} from '../soloEncounter';
import {
  prepareSoloOperation,
  soloOperationDesk,
  cancelSoloOperation,
  launchSoloOperation,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { defaults, restart, withSoloDatabase } from './soloFixture';
import {
  twoUnitCompany,
  freshAccess,
  operationSettings,
  saveProgress,
} from './soloOperationsFixture';

withSoloDatabase();

function unsupportedFutureRules() {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  const first = soloOperationDesk(access);
  const input = {
    ...operationSettings,
    commandId: 'prepare',
    expected: first.head,
    offerId: first.offers[0].id,
    forceId: first.forces[0].id,
  };
  const review = prepareSoloOperation(access, input);
  function changeVersion() {
    soloDatabase()
      .prepare(
        "UPDATE campaigns SET payload=json_set(payload,'$.body.houseRules.baseVersion',999) WHERE id=?",
      )
      .run(access.campaignId);
  }
  return { access, input, review, changeVersion };
}

it('allows withdrawal but never substitutes defaults when a review has unsupported future rules', async () => {
  const { access, input, review, changeVersion } = unsupportedFutureRules();
  changeVersion();
  expect(() => previewSoloEncounter(access, review.selection)).toThrow();
  await expect(launchSoloOperation(access, review)).rejects.toThrow();
  expect(soloOperationDesk(access)).toMatchObject({
    operation: { kind: 'unavailable', launchId: review.launchId },
    rules: null,
    offers: [],
  });
  cancelSoloOperation(access, review.launchId);
  const after = soloOperationDesk(access);
  expect(after).toMatchObject({
    operation: null,
    rules: null,
    offers: [],
    missions: [],
  });
  expect(() =>
    prepareSoloOperation(access, {
      ...input,
      expected: after.head,
      commandId: 'new',
    }),
  ).toThrow();
});

it('recovers the original launch and rejects altered retries despite unsupported future rules', async () => {
  const { access, review, changeVersion } = unsupportedFutureRules();
  const battle = await launchSoloOperation(access, review);
  changeVersion();
  restart();
  expect(await launchSoloOperation(access, review)).toEqual(battle);
  await expect(
    launchSoloOperation(access, { ...review, rosterDigest: 'e'.repeat(64) }),
  ).rejects.toThrow(/different inputs/);
  expect(soloOperationDesk(access)).toMatchObject({
    operation: { kind: 'playing', matchId: battle.session.id },
    rules: null,
  });
});

it('settles the frozen battle once without discarding unsupported future rules', async () => {
  const { access, review, changeVersion } = unsupportedFutureRules();
  const { session } = await launchSoloOperation(access, review);
  const final = commitSoloAction(access, session.id, session.events.length, {
    kind: 'Concede',
    side: GameSide.Player,
  });
  changeVersion();
  const rawRules = () =>
    soloDatabase()
      .prepare(
        "SELECT json_extract(payload,'$.body.houseRules') FROM campaigns WHERE id=?",
      )
      .pluck()
      .get(access.campaignId);
  const original = rawRules();
  expect(original).toContain('"baseVersion":999');
  const receipt = applySoloBattle(access, session.id);
  restart();
  expect(rawRules()).toBe(original);
  expect(applySoloBattle(access, session.id)).toEqual(receipt);
  expect(loadSoloBattle(access, session.id)).toEqual(final);
  expect(soloOperationDesk(access)).toMatchObject({
    operation: null,
    rules: null,
    offers: [],
    receipts: [receipt],
    salvage: {
      [receipt.matchId]: {
        matchId: receipt.matchId,
        totalValueMercenary: receipt.salvageValue,
      },
    },
  });
  expect(() => readSoloSource(soloDatabase(), access)).toThrow();
});

it.each(['snapshot', 'journal'] as const)(
  'runs a reviewed %s campaign from an assigned wizard roster through two deployments',
  async (mode) => {
    const access = freshAccess();
    enrollSoloWorkspace(access, twoUnitCompany(), mode);
    const desk = () => soloOperationDesk(access);
    const first = desk();
    expect(first.offers.length).toBeGreaterThan(1);
    // The form fills in what the planet of each offer sets.
    for (const { planet } of first.offers)
      expect(planet).toMatchObject({
        gravity: expect.any(Number),
        atmosphere: expect.any(String),
      });
    expect(first.units.map((u) => u.readiness)).toEqual(['Ready', 'Ready']);
    expect(first.pilots).toHaveLength(3);
    expect(first.forces[0].unitIds).toEqual(['alpha', 'bravo']);
    expect(first.offers[0].victory).toBeGreaterThan(0);
    const raw = {
      ...operationSettings,
      commandId: 'prepare-one',
      expected: first.head,
      forceId: first.forces[0].id,
      offerId: first.offers[0].id,
    };
    expect(() =>
      prepareSoloOperation(access, { ...raw, payment: 9999 }),
    ).toThrow();
    expect(() =>
      prepareSoloOperation(access, { ...raw, rosterUnitIds: ['stranger'] }),
    ).toThrow();
    expect(desk()).toEqual(first);
    const review = prepareSoloOperation(access, raw);
    const current = desk();
    expect(current.operation).toMatchObject({
      kind: 'review',
      request: review,
      settings: expect.objectContaining(operationSettings),
    });
    expect(current.missions[0].result).toBe('pending');
    expect(getPilotRepository().list()).toHaveLength(4);
    restart();
    expect(prepareSoloOperation(access, raw)).toEqual(review);
    expect(() =>
      prepareSoloOperation(access, { ...raw, turnLimit: 5 }),
    ).toThrow(/different/);
    expect(getPilotRepository().list()).toHaveLength(4);
    await expect(
      launchSoloOperation(access, { ...review, launchId: 'fake' }),
    ).rejects.toThrow(/review/);
    expect(await launchSoloOperation(access, review)).toEqual(
      await launchSoloEncounter(access, review),
    );
    const battle = await launchSoloOperation(access, review);
    const { session } = battle;
    expect(session.units).toHaveLength(2);
    expect(
      session.units.find((unit) => unit.side === GameSide.Player)!.pilotRef,
    ).toBe(first.pilots[1].pilotId);
    expect(session.config.houseRules?.values.rangedPenaltyPerWound).toBe(0);
    expect(desk().operation).toMatchObject({
      kind: 'playing',
      matchId: session.id,
    });
    expect(() => cancelSoloOperation(access, review.launchId)).toThrow();
    executeSoloCampaignCommand(access, {
      kind: 'SetHouseRules',
      expected: desk().head,
      commandId: 'reset',
      selection: defaults,
    });
    restart();
    expect(
      loadSoloBattle(access, session.id).session.config.houseRules,
    ).toEqual(session.config.houseRules);
    commitSoloAction(access, session.id, session.events.length, {
      kind: 'Concede',
      side: GameSide.Player,
    });
    const pending = desk();
    expect(pending.operation).toMatchObject({
      kind: 'ended',
      matchId: session.id,
    });
    expect(() =>
      prepareSoloOperation(access, {
        ...raw,
        commandId: 'two',
        expected: pending.head,
      }),
    ).toThrow(/pending|finish|apply/i);
    const receipt = applySoloBattle(access, session.id);
    expect(receipt.payment).toBe(first.offers[0].defeat);
    restart();
    const second = desk();
    expect(second.balance).toBe(first.balance + receipt.payment);
    expect(second.operation).toBeNull();
    expect(second.pilots.map((p) => p.campaignMissions)).toEqual([0, 1, 0]);
    expect(second.missions[0]).toMatchObject({
      result: 'defeat',
      gameSessionId: session.id,
    });
    expect(second.rules?.recorded.values.rangedPenaltyPerWound).toBe(1);
    expect(second.offers).not.toEqual(first.offers);
    const next = {
      ...raw,
      commandId: 'prepare-two',
      expected: second.head,
      offerId: second.offers[0].id,
    };
    const nextReview = prepareSoloOperation(access, next);
    const replay = await launchSoloOperation(access, nextReview);
    expect(replay.session.config.houseRules?.values.rangedPenaltyPerWound).toBe(
      1,
    );
    expect(replay.session.config.scenarioId).not.toBe(
      session.config.scenarioId,
    );
    expect(
      replay.session.units.find((unit) => unit.side === GameSide.Player)!
        .campaignCondition,
    ).toEqual(
      session.units.find((unit) => unit.side === GameSide.Player)!
        .campaignCondition,
    );
    expect(applySoloBattle(access, session.id)).toEqual(receipt);
    expect(
      readSoloSource(soloDatabase(), access).record.body.processedBattleIds,
    ).toEqual([session.id]);
  },
);

it('offers a follow-up to the last won mission for one round', async () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  // Fighters near every contract, so no draw decides this test.
  saveProgress(access, (body) => ({
    ...body,
    options: { ...body.options, enemyAirSupport: 100 },
  }));
  const desk = () => soloOperationDesk(access);
  const review = (commandId: string, index: number) => {
    const { head, forces, offers } = desk();
    return prepareSoloOperation(access, {
      ...operationSettings,
      commandId,
      expected: head,
      forceId: forces[0].id,
      offerId: offers[index].id,
    });
  };
  /** Fights the reviewed mission, which `loser` gives up. */
  const fight = async (
    launch: Awaited<ReturnType<typeof review>>,
    loser: GameSide,
  ) => {
    const battle = await launchSoloOperation(access, launch);
    const { session } = battle;
    const db = soloDatabase();
    // No route lets the player concede for the opponent, so the test does.
    const ended = saveCampaignBattle(
      resolveCampaignAction(battle, { kind: 'Concede', side: loser }),
    );
    db.transaction(() => {
      const { ownerId } = readSoloSource(db, access);
      const { campaignId } = access;
      const key = { matchId: session.id };
      const record = readSoloBattle(db, campaignId, ownerId, key)!;
      advanceSoloBattle(db, record, ended);
      getEncounterService().completeEncounter(
        record.encounterId,
        session.id,
        ended.events,
      );
    }).immediate();
    // A seed on which this contract leads to a follow-up.
    const { id } = readSoloSource(soloDatabase(), access).record.body;
    let rngSeed = 0;
    while (
      createKeyedRandom(
        { id, rngSeed },
        `follow-up:${launch.selection.missionId}`,
      )() >= 0.5
    )
      rngSeed += 1;
    saveProgress(access, (body) => ({ ...body, rngSeed }));
    applySoloBattle(access, session.id);
  };

  const first = review('one', 0);
  expect(desk().offers).toEqual([]);
  await fight(first, GameSide.Opponent);
  const won = desk();
  expect(won.missions[0]).toMatchObject({ result: 'victory' });
  expect(won.offers.map(({ followUp }) => followUp)).toEqual([
    undefined,
    undefined,
    undefined,
    true,
  ]);

  // Withdrawing from it brings it back; losing it ends the chain.
  const staged = review('two', 3);
  // A prepared battle keeps its settings, whatever the planet. The enemy was
  // chosen here (`operationSettings`), and fighters help only a matched one.
  const { planet: _planet, ...followUp } = won.offers[3]!;
  expect(followUp.airSupport).toBe(true);
  expect(desk().operation).toMatchObject({
    offer: { ...followUp, airSupport: false },
  });
  expect(desk().operation).not.toHaveProperty('offer.planet');
  cancelSoloOperation(access, staged.launchId);
  expect(desk().offers).toEqual(won.offers);
  await fight(review('three', 3), GameSide.Player);
  expect(desk().offers).toHaveLength(3);
  expect(
    readSoloSource(soloDatabase(), access).record.body.contractMarket?.offers,
  ).toEqual([]);
});

it('saves no contract, force, encounter, pilot, or journal checkpoint on a refused review and supports cancelling a staged selection', async () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'journal');
  const first = soloOperationDesk(access);
  const raw = {
    ...operationSettings,
    commandId: 'offer',
    expected: first.head,
    offerId: first.offers[1].id,
    forceId: first.forces[0].id,
  };
  const db = soloDatabase();
  const count = () =>
    ['pilots', 'forces', 'encounters'].map((table) =>
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
        .get(table)
        ? db
            .prepare('SELECT COUNT(*) FROM ' + table)
            .pluck()
            .get()
        : 0,
    );
  const before = count();
  expect(() =>
    prepareSoloOperation(access, { ...raw, opponentRef: 'not-a-design' }),
  ).toThrow();
  db.exec(
    "CREATE TEMP TRIGGER fail_review BEFORE INSERT ON solo_operation_reviews BEGIN SELECT RAISE(ABORT,'review interrupted'); END",
  );
  expect(() => prepareSoloOperation(access, raw)).toThrow(/review interrupted/);
  db.exec('DROP TRIGGER fail_review');
  expect(soloOperationDesk(access)).toEqual(first);
  expect(count()).toEqual(before);
  const review = prepareSoloOperation(access, raw);
  expect(() =>
    prepareSoloOperation(access, { ...raw, commandId: 'other' }),
  ).toThrow();
  executeSoloCampaignCommand(access, {
    kind: 'SetHouseRules',
    expected: review.expected,
    commandId: 'reset',
    selection: defaults,
  });
  await expect(launchSoloOperation(access, review)).rejects.toThrow(
    /rules changed/i,
  );
  const replaced = soloOperationDesk(access).operation;
  expect(replaced?.kind).toBe('review');
  cancelSoloOperation(access, review.launchId);
  expect(count()).toEqual(before);
  expect(soloOperationDesk(access).missions).toEqual([]);
  await expect(launchSoloOperation(access, review)).rejects.toThrow();
  expect(() => prepareSoloOperation(access, raw)).toThrow();
});
