import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { commitHouseRules } from '@/lib/campaign/authority/campaignRulesCommand';
import { saveOrdinaryCampaign } from '@/lib/campaign/authority/newCampaignRules';
import {
  withSoloDatabase,
  restart,
  setupSolo,
  nondefault,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import { linkBattleEncounter } from '@/lib/campaign/contracts/contractBattles';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { replayCampaignLink } from '@/lib/replay-library/eventMetadata';
import battleRules from '@/pages/api/encounters/[id]/battle-rules';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import { createContract } from '@/types/campaign/Mission';
import { EncounterStatus } from '@/types/encounter';
import { ForceType } from '@/types/force';
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { isPublishedBattleHistory } from '@/utils/gameplay/battleOpening';
import {
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSession';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

withSoloDatabase();
// A launch reads its units, so it needs the real catalog, as on the live server.
beforeAll(() =>
  installCatalogJsonReader(async (sitePath) =>
    JSON.parse(await readFile(join(process.cwd(), 'public', sitePath), 'utf8')),
  ),
);

const campaignId = 'ordinary-campaign';
function record() {
  const saved = readCampaign(campaignId);
  if (saved.kind !== 'ok') throw new Error('missing campaign');
  return saved.record;
}
function edit() {
  const db = getSQLiteService().getDatabase();
  db.transaction(() => {
    const before = record();
    const head = { kind: 'snapshot', version: before.version } as const;
    return commitHouseRules(
      db,
      {
        ownerId: before.instanceId,
        record: before,
        head,
        readSelection: () => before.body.houseRules,
        readCommitted: () => ({
          head: { kind: 'snapshot', version: record().version },
          selection: record().body.houseRules!,
        }),
      },
      {
        kind: 'SetHouseRules',
        commandId: 'edit-2',
        selection: nondefault,
        expected: head,
      },
    );
  }).immediate();
}
function fixture(pending = false) {
  const { playerForceId, unitRef, unitId, selection } = setupSolo('snapshot');
  const base = buildPopulatedCampaign();
  const envelope = buildSerializedCampaign(
    { ...base, id: campaignId },
    'encounter-test',
    0,
  );
  const saved = (pending ? saveCampaign : saveOrdinaryCampaign)(envelope, 0);
  expect(saved.kind).toBe('ok');
  const service = getEncounterService();
  const clone = service.cloneEncounter(
    selection.encounterId,
    'Ordinary Campaign',
  );
  if (!clone.id) throw new Error(clone.error);
  const id = clone.id;
  const slot = getForceRepository().getForceById(playerForceId)!.assignments[0];
  const assign = (target: string) =>
    getForceRepository().updateAssignment(slot.id, {
      unitId: unitRef,
      rosterUnitId: unitId,
      campaignId: target,
    });
  expect(assign(campaignId).success).toBe(true);
  const encounter = service.getEncounter(id)!;
  const config = buildGameConfigFromEncounter(encounter, {
    campaignId,
    contractId: 'mission',
    scenarioId: id,
  });
  const create = () =>
    startGame(
      createGameSession(
        {
          ...config,
          seed: 73,
          houseRules: reviewHouseRules(record().body.houseRules).recorded,
        },
        [],
      ),
      GameSide.Player,
    );
  return { id, service, encounter, create, config, assign };
}

/** A fixture whose battle is launched and linked. */
function linkedFixture() {
  const linked = fixture();
  const session = linked.create();
  expect(
    linked.service.linkGameSession(linked.id, session.id, session.events),
  ).toMatchObject({ success: true });
  return { ...linked, session };
}

function changed(
  events: readonly IGameEvent[],
  patch: Partial<IGameCreatedPayload['config']>,
) {
  const [created, ...rest] = events;
  const payload = created.payload as IGameCreatedPayload;
  return [
    {
      ...created,
      payload: { ...payload, config: { ...payload.config, ...patch } },
    },
    ...rest,
  ];
}

it('links a verified selection, preserves the exact opening through restart and rejects later substitutions', () => {
  const { service, id, create } = fixture();
  edit();
  const session = create();
  expect(session.config.houseRules?.values.rangedPenaltyPerWound).toBe(0);
  expect(isPublishedBattleHistory(session.id, session.events)).toBe(false);
  expect(service.linkGameSession(id, session.id, session.events)).toMatchObject(
    { success: true },
  );
  const terminal = endGame(session, GameSide.Player, 'concede').events;
  restart();
  const fresh = getEncounterService();
  expect(fresh.linkGameSession(id, session.id, session.events)).toMatchObject({
    success: true,
  });
  expect(
    fresh.completeEncounter(id, session.id, changed(terminal, { seed: 74 }))
      .success,
  ).toBe(false);
  expect(fresh.getEncounter(id)?.status).toBe(EncounterStatus.Launched);
  expect(fresh.completeEncounter(id, session.id, terminal)).toMatchObject({
    success: true,
  });
  expect(fresh.completeEncounter(id, session.id, terminal)).toMatchObject({
    success: true,
  });
});

it('never mints a replacement host identity while reading the rules', () => {
  const { id, encounter } = fixture();
  const db = getSQLiteService().getDatabase();
  db.prepare('DELETE FROM campaign_host_instance').run();
  expect(() =>
    getEncounterRepository().battleRules(encounter, campaignId),
  ).toThrow();
  expect(
    db.prepare('SELECT instance_id FROM campaign_host_instance').get(),
  ).toBeUndefined();
  expect(getEncounterService().getEncounter(id)?.status).toBe(
    EncounterStatus.Ready,
  );
});

it('requires a stored campaign assignment before accepting an arbitrary claimed campaign', () => {
  const { service, id, create } = fixture();
  const db = getSQLiteService().getDatabase();
  db.prepare(
    'UPDATE force_assignments SET campaign_id=NULL WHERE campaign_id=?',
  ).run(campaignId);
  const launch = create();
  expect(service.linkGameSession(id, launch.id, launch.events)).toMatchObject({
    success: false,
    error: expect.stringMatching(/campaign/i),
  });
  expect(service.getEncounter(id)?.gameSessionId).toBeUndefined();
});

it('refuses an ordinary exact retry once the campaign loses source authority', () => {
  const { service, id, session } = linkedFixture();
  const db = getSQLiteService().getDatabase();
  const before = record();
  const next = {
    ...before,
    // A complete replica record: an incomplete one is refused as unreadable
    // and never reaches the source check.
    authority: {
      role: 'replica',
      sourceInstanceId: 'another-host',
      grantId: 'grant-1',
      scopes: ['campaign'],
    },
  };
  db.prepare('UPDATE campaigns SET payload=? WHERE id=?').run(
    JSON.stringify(next),
    campaignId,
  );
  expect(service.linkGameSession(id, session.id, session.events).success).toBe(
    false,
  );
  expect(readCampaign(campaignId).kind).toBe('ok');
});

it('refuses an intervening selection edit at commit without consuming the launch, then accepts the new choice', () => {
  const { service, id, create } = fixture();
  const stale = create();
  edit();
  expect(service.linkGameSession(id, stale.id, stale.events)).toMatchObject({
    success: false,
    error: expect.stringMatching(/review|refresh/i),
  });
  expect(service.getEncounter(id)?.gameSessionId).toBeUndefined();
  const current = create();
  expect(service.linkGameSession(id, current.id, current.events)).toMatchObject(
    { success: true },
  );
});

it('reuses the accepted match after an edit and checks the opening before a replay write', () => {
  const { service, id, create, session } = linkedFixture();
  edit();
  const terminal = endGame(session, GameSide.Player, 'concede').events;
  expect(service.linkGameSession(id, session.id, session.events).success).toBe(
    true,
  );
  expect(service.canPublishEncounter(id, session.id, terminal)).toBe(true);
  expect(replayCampaignLink(terminal[0])).toEqual({ campaignId });
  for (const patch of [
    { seed: 44 },
    { houseRules: create().config.houseRules },
    { campaignId: null },
  ]) {
    const events = changed(terminal, patch);
    expect(service.canPublishEncounter(id, session.id, events)).toBe(false);
    expect(service.completeEncounter(id, session.id, events).success).toBe(
      false,
    );
  }
  expect(service.completeEncounter(id, session.id, terminal).success).toBe(
    true,
  );
});

it('refuses a re-signed opening whose rules or campaign the owner rejects, then accepts the stored one', () => {
  const { service, id, session } = linkedFixture();
  const terminal = endGame(session, GameSide.Player, 'concede').events;
  const db = getSQLiteService().getDatabase();
  const stored = db
    .prepare(
      'SELECT campaign_id,opening,digest FROM encounter_battle_openings WHERE match_id=?',
    )
    .get(session.id) as {
    campaign_id: string;
    opening: string;
    digest: string;
  };
  const resign = (
    campaign: string,
    edit: (config: Record<string, unknown>) => void,
  ) => {
    const first = JSON.parse(stored.opening) as IGameEvent;
    edit(
      (first.payload as IGameCreatedPayload).config as unknown as Record<
        string,
        unknown
      >,
    );
    db.prepare(
      'UPDATE encounter_battle_openings SET campaign_id=?,opening=?,digest=? WHERE match_id=?',
    ).run(campaign, JSON.stringify(first), hashState(first), session.id);
    return [first, ...terminal.slice(1)];
  };
  const forgeries = [
    () =>
      resign(campaignId, (config) => {
        config.houseRules = {
          ...(config.houseRules as object),
          values: { rangedPenaltyPerWound: 'x' },
        };
      }),
    () =>
      resign('other-campaign', (config) => {
        config.campaignId = 'other-campaign';
      }),
  ];
  for (const forge of forgeries) {
    const events = forge();
    expect(service.canPublishEncounter(id, session.id, events)).toBe(false);
    expect(service.completeEncounter(id, session.id, events)).toMatchObject({
      success: false,
      error: 'Battle does not match its accepted encounter opening.',
    });
    expect(service.getEncounter(id)?.status).toBe(EncounterStatus.Launched);
  }
  db.prepare(
    'UPDATE encounter_battle_openings SET campaign_id=?,opening=?,digest=? WHERE match_id=?',
  ).run(stored.campaign_id, stored.opening, stored.digest, session.id);
  expect(service.canPublishEncounter(id, session.id, terminal)).toBe(true);
  expect(service.completeEncounter(id, session.id, terminal)).toMatchObject({
    success: true,
  });
});

/** Saves a contract battle that these encounters were opened for, in order. */
function openedFor(...encounterIds: readonly string[]) {
  const saved = record();
  let contract: IContract = {
    ...createContract({
      id: 'contract-1',
      name: 'Raid',
      employerId: 'davion',
      targetId: 'liao',
    }),
    battles: [{ id: 'battle-1' } as IContractBattle],
  };
  for (const encounterId of encounterIds)
    contract = linkBattleEncounter(contract, 'battle-1', encounterId);
  getSQLiteService()
    .getDatabase()
    .prepare('UPDATE campaigns SET payload=? WHERE id=?')
    .run(
      JSON.stringify({
        ...saved,
        body: { ...saved.body, missions: [[contract.id, contract]] },
      }),
      campaignId,
    );
}

it('starts a contract battle only in the encounter the saved campaign names for it', () => {
  const { service, id, encounter, create } = fixture();
  const session = create();
  // Reviewed while it was the battle's own; replaced before the launch.
  openedFor(id);
  expect(
    getEncounterRepository().battleRules(encounter, campaignId),
  ).toBeDefined();
  openedFor(id, 'encounter-2');
  const refusal = /^This battle was launched again/;
  expect(service.linkGameSession(id, session.id, session.events)).toMatchObject(
    { success: false, error: expect.stringMatching(refusal) },
  );
  expect(() =>
    getEncounterRepository().battleRules(encounter, campaignId),
  ).toThrow(refusal);
  expect(service.getEncounter(id)?.status).toBe(EncounterStatus.Ready);
  expect(service.getEncounter(id)?.gameSessionId).toBeUndefined();

  // Its own again, as when the server's copy takes a battle fought here.
  openedFor(id, 'encounter-2', id);
  expect(service.linkGameSession(id, session.id, session.events)).toMatchObject(
    { success: true },
  );
});

it('keeps a started battle’s own match after its encounter was replaced, but starts no other in it', () => {
  const { service, id, create, session } = linkedFixture();
  openedFor(id, 'encounter-2');
  const second = create();
  expect(
    service.linkGameSession(id, second.id, second.events, { restart: true }),
  ).toMatchObject({
    success: false,
    error: expect.stringMatching(/^This battle was launched again/),
  });
  expect(service.getEncounter(id)?.gameSessionId).toBe(session.id);
  expect(
    service.linkGameSession(id, session.id, session.events, { restart: true }),
  ).toMatchObject({ success: true });
  const terminal = endGame(session, GameSide.Player, 'concede').events;
  expect(service.completeEncounter(id, session.id, terminal)).toMatchObject({
    success: true,
  });
});

function storedOpenings(encounterId: string) {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      'SELECT match_id,campaign_id,opening,digest FROM encounter_battle_openings WHERE encounter_id=?',
    )
    .all(encounterId);
}

function deleteForces(...forceIds: readonly string[]) {
  for (const forceId of forceIds)
    expect(getForceRepository().deleteForce(forceId)).toMatchObject({
      success: true,
    });
}

/**
 * The force cascade considers Draft only once both slots are empty, so both
 * forces go. This encounter is neither a solo battle nor a hosted match: its
 * stored opening is the only thing that can keep it launched.
 */
it('keeps a stored campaign battle launched and linked after both forces are deleted, and deletable only once it completes', () => {
  const { service, id, encounter, session } = linkedFixture();
  const stored = storedOpenings(id);
  expect(stored).toMatchObject([
    { match_id: session.id, campaign_id: campaignId },
  ]);
  deleteForces(
    encounter.playerForce!.forceId,
    encounter.opponentForce!.forceId,
  );
  restart();
  const fresh = getEncounterService();
  const kept = fresh.getEncounter(id)!;
  expect([kept.playerForce ?? null, kept.opponentForce ?? null]).toEqual([
    null,
    null,
  ]);
  expect(kept).toMatchObject({
    status: EncounterStatus.Launched,
    gameSessionId: session.id,
  });
  expect(storedOpenings(id)).toEqual(stored);
  expect(fresh.deleteEncounter(id)).toMatchObject({
    success: false,
    error: expect.stringMatching(/launched/i),
  });
  const terminal = endGame(session, GameSide.Player, 'concede').events;
  expect(fresh.canPublishEncounter(id, session.id, terminal)).toBe(true);
  expect(fresh.completeEncounter(id, session.id, terminal)).toMatchObject({
    success: true,
  });
  expect(fresh.getEncounter(id)).toMatchObject({
    status: EncounterStatus.Completed,
    gameSessionId: session.id,
  });
  expect(fresh.deleteEncounter(id)).toMatchObject({ success: true });
  expect(fresh.getEncounter(id)).toBeNull();
});

/**
 * A standalone launch stores no opening. The campaign battle's stored opening
 * in the same database must not keep this other encounter launched.
 */
it('returns a launched encounter with no stored match to draft and clears its link beside a stored campaign battle', () => {
  const { service, id, session: bound } = linkedFixture();
  const unbound = (name: string) => {
    const force = getForceRepository().createForce({
      name,
      forceType: ForceType.Lance,
    });
    if (!force.id) throw new Error(force.error);
    return force.id;
  };
  const playerForceId = unbound('Unbound player');
  const opponentForceId = unbound('Unbound opponent');
  const created = service.createEncounter({ name: 'Standalone' });
  if (!created.id) throw new Error(created.error);
  const standalone = created.id;
  expect(
    service.updateEncounter(standalone, { playerForceId, opponentForceId }),
  ).toMatchObject({ success: true });
  const local = startGame(
    createGameSession(
      buildGameConfigFromEncounter(service.getEncounter(standalone)!),
      [],
    ),
    GameSide.Player,
  );
  expect(
    service.linkGameSession(standalone, local.id, local.events),
  ).toMatchObject({ success: true });
  expect(service.getEncounter(standalone)).toMatchObject({
    status: EncounterStatus.Launched,
    gameSessionId: local.id,
  });
  expect(storedOpenings(standalone)).toEqual([]);
  expect(storedOpenings(id)).toHaveLength(1);
  deleteForces(playerForceId, opponentForceId);
  const demoted = service.getEncounter(standalone)!;
  expect([demoted.playerForce ?? null, demoted.opponentForce ?? null]).toEqual([
    null,
    null,
  ]);
  expect(demoted.status).toBe(EncounterStatus.Draft);
  expect(demoted.gameSessionId).toBeUndefined();
  expect(service.getEncounter(id)).toMatchObject({
    status: EncounterStatus.Launched,
    gameSessionId: bound.id,
  });
});

it('refuses unlinked, historical and conflicting campaigns on a new campaign launch', () => {
  const { service, id, config, assign, create } = fixture();
  const unbound = createGameSession({ ...config, campaignId: null }, []);
  const legacy = historicalBattleOpening('old', config);
  expect(service.linkGameSession(id, unbound.id, unbound.events).success).toBe(
    false,
  );
  expect(service.linkGameSession(id, legacy.gameId, [legacy]).success).toBe(
    false,
  );
  const session = create();
  expect(assign('other').success).toBe(true);
  expect(service.linkGameSession(id, session.id, session.events).success).toBe(
    false,
  );
  expect(service.getEncounter(id)?.status).toBe(EncounterStatus.Ready);
});

it('never promotes an unknown imported campaign to standalone defaults', async () => {
  const { service, id } = fixture(true);
  await expect(
    service.launchEncounter(id, { campaignId }),
  ).resolves.toMatchObject({
    success: false,
    error: expect.stringMatching(/confirm|review/i),
  });
  expect(service.getEncounter(id)?.status).toBe(EncounterStatus.Ready);
});

it('binds the server-created opening without trusting supplied overrides', async () => {
  const { service, id } = fixture();
  edit();
  await expect(
    service.launchEncounter(id, { campaignId, houseRules: {} } as never),
  ).resolves.toMatchObject({ success: false });
  await expect(
    service.launchEncounter(id, { campaignId }),
  ).resolves.toMatchObject({ success: true });
  const { gameSessionId } = service.getEncounter(id)!;
  const row = getSQLiteService()
    .getDatabase()
    .prepare('SELECT opening FROM encounter_battle_openings WHERE match_id=?')
    .get(gameSessionId) as { opening: string };
  const created = JSON.parse(row.opening);
  expect(created).toMatchObject({
    gameId: gameSessionId,
    payload: {
      replayFidelityVersion: 4,
      turnSequence: 'alternating',
      config: {
        seed: expect.any(Number),
        houseRules: reviewHouseRules(record().body.houseRules).recorded,
      },
    },
  });
});

it('previews the stored selection only for the local campaign and blocks a protected assignment', () => {
  const { id, assign } = fixture();
  function request(campaign: string, host = 'localhost:3600') {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'GET',
      headers: { host },
      query: { id, campaignId: campaign },
    });
    battleRules(req, res);
    return res;
  }
  edit();
  expect(request(campaignId)._getJSONData()).toEqual({
    campaignId,
    encounterId: id,
    selection: record().body.houseRules,
  });
  expect(request('other').statusCode).toBe(409);
  expect(request(campaignId, 'other.test').statusCode).toBe(403);
  expect(assign('campaign-17').success).toBe(true);
  expect(request(campaignId).statusCode).toBe(409);
});
