/**
 * A commander and a company of the co-op host: kept by the browser save and
 * the server's saved campaign, told to the guests, and there when a guest
 * loads it, with the wounds and fatigue of the people.
 *
 * The real item route, real SQLite on a temp file, real bearers, a live co-op
 * host in the shared registry with a guest on its live delivery, and the real
 * campaign, roster and persistence stores. Only `fetch` is routed to the route
 * in process.
 */
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  bearerOf,
  callId,
  mintIdentity,
  replayed,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { buildCampaignAuthoritativeState } from '@/lib/campaign/coop/campaignAuthoritativeState';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { _resetActiveCoopHosts } from '@/lib/campaign/coop/coopHostRegistry';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  addForce,
  moveLanceUnder,
  moveUnitToForce,
  setForceCommander,
} from '@/stores/campaign/campaignForceActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { deserializeCampaign } from '@/stores/campaign/useCampaignStore.persistence';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

const ROOM = 'ABC234';
const MATCH = 'match-coop-command';

const live = () => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();
const row = (): SerializedCampaign => {
  const read = readCampaign(live().id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const idOf = (name: string) =>
  [...live().forces.values()].find((force) => force.name === name)!.id;

interface ISession {
  readonly entry: ICampaignHostRegistryEntry;
  /** Every campaign state the guest was sent. */
  readonly guest: ICampaignAuthoritativeState[];
  readonly hostWire: string;
  readonly memberWire: string;
}

/** Answers `/api/campaigns/:id` with the real route; anything else is 404. */
async function route(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = String(input);
  const match = /^\/api\/campaigns\/([^/?]+)$/.exec(url);
  if (!match) {
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  }
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const answer = await callId(
    (init?.method ?? 'GET') as 'GET' | 'PUT',
    decodeURIComponent(match[1]),
    init?.body ? JSON.parse(String(init.body)) : undefined,
    headers.Authorization?.replace('Bearer ', ''),
  );
  return {
    ok: answer.status >= 200 && answer.status < 300,
    status: answer.status,
    json: async () => answer.json,
  } as Response;
}

const save = () => useCampaignPersistenceStore.getState().saveCampaign();

/** A saved co-op host campaign with one crewed unit, hosted live, a guest attached. */
async function hostSession() {
  const id = campaignStore()
    .getState()
    .createCampaign('Co-op Command', 'mercenary', undefined, {
      coopSession: createHostCoopSession(ROOM, MATCH),
    });
  roster().initRoster(id);
  useCampaignRosterStore.setState({
    units: [
      {
        unitId: 'u1',
        unitRef: 'atlas-as7-d',
        unitName: 'Atlas AS7-D',
        chassisVariant: 'Atlas AS7-D',
        readiness: 'Ready',
        pilotId: 'ari',
      },
    ],
    pilots: [
      {
        pilotId: 'ari',
        pilotName: 'Ari',
        status: CampaignPilotStatus.Active,
        primaryRole: CampaignPersonnelRole.PILOT,
        rankIndex: 0,
        wounds: 1,
        fatigue: 9,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: live().currentDate,
      },
    ],
  });
  expect((await save()).status).toBe('saved');

  const host = await bearerOf(await mintIdentity('command-host'));
  const member = await bearerOf(await mintIdentity('command-guest'));
  storeCoopCampaignToken({
    matchId: MATCH,
    playerId: host.playerId,
    wireToken: host.wire,
    displayName: 'Host',
  });
  const entry = await getCampaignHostRegistry().register(MATCH, {
    campaignId: id,
    hostPlayerId: host.playerId,
    roomCode: ROOM,
    state: authoritativeStateFromSerializedCampaign(row()),
  });
  const guest: ICampaignAuthoritativeState[] = [];
  entry.syncSession.attachLiveParticipant((event: ICampaignEvent) => {
    if (event.type === 'CampaignSnapshotPublished')
      guest.push(event.payload.state);
  }, 'guest-player');
  return { id, entry, guest, memberWire: member.wire };
}

useTempCampaignDatabase('coop-command-');

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  _resetCoopRuntimeSessions();
  jest.spyOn(global, 'fetch').mockImplementation(route);
});

afterEach(() => {
  _resetCampaignHostRegistry();
  _resetActiveCoopHosts();
});

it('keeps a commander and a company from the host to a guest', async () => {
  const { id, entry, guest, memberWire } = await hostSession();
  expect(await addForce('Lance')).toBeNull();
  expect(await addForce('Company', FormationLevel.COMPANY)).toBeNull();
  const lance = idOf('Lance');
  const company = idOf('Company');
  expect(await moveUnitToForce('u1', lance)).toBeNull();
  // Neither a commander nor a company with a lance: nothing to say yet.
  expect(guest.at(-1)).not.toHaveProperty('forceCommand');

  expect(await moveLanceUnder(lance, company)).toBeNull();
  expect(await setForceCommander(lance, 'ari')).toBeNull();
  const told = { [lance]: { commanderId: 'ari', parentForceId: company } };
  for (const state of [
    guest.at(-1)!,
    entry.host.getState(),
    await replayed(id),
    buildCampaignAuthoritativeState(live(), roster().units),
    authoritativeStateFromSerializedCampaign(row()),
  ])
    expect(state.forceCommand).toEqual(told);

  // The registration body accepts what the host's builder writes.
  expect(
    CreateMultiplayerMatchBodySchema.safeParse({
      config: { mapRadius: 8, turnLimit: 30 },
      playerIds: ['p1'],
      coopCampaign: {
        campaignId: id,
        state: buildCampaignAuthoritativeState(live(), roster().units),
      },
    }).error?.issues ?? [],
  ).toEqual([]);

  const held = {
    commanderId: 'ari',
    parentForceId: company,
    unitIds: ['u1'],
  };
  // The browser's own saved copy, and the server's saved campaign body.
  // The browser keeps the campaign under its store's one persist name.
  const cached = JSON.parse(
    window.localStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME)!,
  );
  expect(
    deserializeCampaign(cached.state.campaign, new Map(), new Map()).forces.get(
      lance,
    ),
  ).toMatchObject(held);
  expect(new Map(row().body.forces).get(lance)).toMatchObject(held);

  // A guest's browser loads the saved campaign.
  storeCoopCampaignToken({
    matchId: MATCH,
    playerId: 'guest-player',
    wireToken: memberWire,
    displayName: 'Guest',
  });
  window.localStorage.clear();
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  expect(await useCampaignPersistenceStore.getState().loadCampaign(id)).toBe(
    true,
  );
  expect(live().forces.get(lance)).toMatchObject(held);
  // What a battle leaves on a person reaches the guest in the same load.
  expect(roster().pilots).toEqual([
    expect.objectContaining({ pilotId: 'ari', wounds: 1, fatigue: 9 }),
  ]);
});

it('tells the guests when the last commander and company lance are undone', async () => {
  const { entry, guest, id } = await hostSession();
  await addForce('Lance');
  await addForce('Company', FormationLevel.COMPANY);
  const lance = idOf('Lance');
  await moveUnitToForce('u1', lance);
  await moveLanceUnder(lance, idOf('Company'));
  await setForceCommander(lance, 'ari');

  expect(await setForceCommander(lance, undefined)).toBeNull();
  expect(await moveLanceUnder(lance, live().rootForceId)).toBeNull();

  for (const state of [
    guest.at(-1)!,
    entry.host.getState(),
    await replayed(id),
  ])
    expect(state.forceCommand).toEqual({});
});
