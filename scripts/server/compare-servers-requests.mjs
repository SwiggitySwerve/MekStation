// The requests compare-servers.mjs sends to both servers.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const PASSWORD = 'correct horse battery';
const LATER = new Date(Date.now() + 86_400_000).toISOString();
const bearer = (token) => ({ authorization: `Bearer ${token}` });
const campaign = JSON.parse(
  fs.readFileSync(
    `${root}e2e/scenario-packs/campaign/navigation-briefing.campaign.json`,
    'utf8',
  ),
);
const at = (id) => encodeURIComponent(id);

/** The public key in a wire token this server signed. */
const issuerKey = (token) =>
  JSON.parse(Buffer.from(token, 'base64').toString()).publicKey;

/** The shortest history the replay and encounter routes accept. */
function gameEvents(gameId, encounterId, ended = false) {
  const event = (sequence, type, payload) => ({
    id: `${gameId}-${sequence}`,
    gameId,
    sequence,
    timestamp: '2026-01-01T00:00:00.000Z',
    type,
    turn: 0,
    phase: 'initiative',
    payload,
  });
  return [
    event(0, 'game_created', {
      config: { mapRadius: 4, turnLimit: 5, encounterId },
      units: [],
    }),
    ...(ended
      ? [event(1, 'game_ended', { winner: 'draw', reason: 'turn_limit' })]
      : []),
  ];
}

/**
 * The main create, change and delete flows. `call` sends one request per
 * server and returns both answers; ids each server makes are kept apart.
 * Returns the ids of what is left behind.
 */
export async function writes(call, { suffix, guest }) {
  const sides = [{}, {}];
  const ids = sides;
  /** Sends `build(ids)` for each side, then keeps what `keep` picks. */
  const step = async (method, build, keep) => {
    const requests = sides.map((side) => ({ method, ...build(side) }));
    const answers = await call(...requests);
    if (keep)
      sides.forEach((side, i) => {
        if (answers[i].status < 300)
          Object.assign(side, keep(answers[i].json, answers[i].headers));
      });
  };
  const post = (build, keep) => step('POST', build, keep);
  const put = (build, keep) => step('PUT', build, keep);
  const patch = (build, keep) => step('PATCH', build, keep);
  const remove = (build, keep) => step('DELETE', build, keep);
  const get = (build, keep) => step('GET', build, keep);
  const fixed = (url, body, headers) => () => ({ url, body, headers });

  // Identity, then the tokens it signs.
  await post(
    fixed('/api/vault/identity', {
      displayName: `Host ${suffix}`,
      password: PASSWORD,
    }),
  );
  await post(fixed('/api/vault/identity/unlock', { password: PASSWORD }));
  await patch(fixed('/api/vault/identity', { displayName: 'Host' }));
  await post(
    fixed('/api/multiplayer/auth/token', {
      password: PASSWORD,
      displayName: 'Host',
    }),
    (b) => ({ token: b.token, playerId: b.playerId }),
  );
  const auth = (side) => bearer(side.token);
  await post(
    fixed('/api/multiplayer/auth/local-seats', {
      action: 'provision',
      seatId: 'local-seat-2',
      operatorPassword: PASSWORD,
      expectedGeneration: suffix === 'seed' ? 0 : 1,
      operationId: `provision-${suffix}`,
      password: PASSWORD,
      label: 'Second seat',
    }),
  );
  await post(
    fixed('/api/multiplayer/auth/local-seats', {
      action: 'mint',
      seatId: 'local-seat-2',
      password: PASSWORD,
    }),
  );
  await get(fixed('/api/multiplayer/auth/local-seats'));

  // Pilots. The first has experience to spend.
  await post(
    fixed('/api/pilots', {
      mode: 'full',
      options: {
        identity: { name: 'Anna' },
        type: 'persistent',
        skills: { gunnery: 4, piloting: 5 },
        startingXp: 5000,
      },
    }),
    (b) => ({ Anna: b.id }),
  );
  for (const name of ['Boris', 'Clara'])
    await post(
      fixed('/api/pilots', {
        mode: 'template',
        template: 'regular',
        identity: { name },
      }),
      (b) => ({ [name]: b.id }),
    );
  const pilotUrl = (side, rest = '') => `/api/pilots/${at(side.Anna)}${rest}`;
  await put((s) => ({ url: pilotUrl(s), body: { callsign: 'Ace' } }));
  await post((s) => ({ url: pilotUrl(s, '/improve-gunnery'), body: {} }));
  await post((s) => ({ url: pilotUrl(s, '/improve-piloting'), body: {} }));
  await post((s) => ({
    url: pilotUrl(s, '/purchase-ability'),
    body: { spaId: 'iron_man' },
  }));
  await remove((s) => ({
    url: pilotUrl(s, '/purchase-ability'),
    body: { spaId: 'iron_man' },
  }));

  // Forces.
  const force = (name) =>
    post(fixed('/api/forces', { name, forceType: 'lance' }), (b) => ({
      [name]: b.forceId ?? b.force?.id ?? b.id,
    }));
  await force('Red');
  await force('Blue');
  for (const name of ['Red', 'Blue'])
    await get(
      (s) => ({ url: `/api/forces/${at(s[name])}` }),
      (b) => ({
        [`${name}Slots`]: (b.force ?? b).assignments?.map((slot) => slot.id),
      }),
    );
  const slot = (name, index, body) =>
    put((s) => ({
      url: `/api/forces/assignments/${at(s[`${name}Slots`]?.[index])}`,
      body: body(s),
    }));
  await slot('Red', 0, (s) => ({ pilotId: s.Anna, unitId: 'atlas-as7-d' }));
  await slot('Red', 1, (s) => ({ pilotId: s.Clara, unitId: 'locust-lct-1v' }));
  await slot('Blue', 0, (s) => ({ pilotId: s.Boris, unitId: 'locust-lct-1v' }));
  await post((s) => ({
    url: '/api/forces/assignments/swap',
    body: { assignmentId1: s.RedSlots?.[0], assignmentId2: s.RedSlots?.[1] },
  }));
  await remove((s) => ({
    url: `/api/forces/assignments/${at(s.RedSlots?.[1])}`,
  }));
  await patch((s) => ({
    url: `/api/forces/${at(s.Red)}`,
    body: { description: 'The red side' },
  }));
  await post(
    (s) => ({
      url: `/api/forces/${at(s.Red)}/clone`,
      body: { newName: 'Red copy' },
    }),
    (b) => ({ copy: b.forceId ?? b.force?.id ?? b.id }),
  );
  await remove((s) => ({ url: `/api/forces/${at(s.copy)}` }));

  // Encounters.
  await post(fixed('/api/encounters/seed-samples', {}));
  await post(
    fixed('/api/encounters', { name: `Ford ${suffix}`, template: 'duel' }),
    (b) => ({ encounter: b.encounterId ?? b.encounter?.id ?? b.id }),
  );
  const encounter = (side, rest = '') =>
    `/api/encounters/${at(side.encounter)}${rest}`;
  await patch((s) => ({ url: encounter(s), body: { description: 'At dawn' } }));
  await put((s) => ({
    url: encounter(s, '/template'),
    body: { template: 'skirmish' },
  }));
  await put((s) => ({
    url: encounter(s, '/player-force'),
    body: { forceId: s.Red },
  }));
  await put((s) => ({
    url: encounter(s, '/opponent-force'),
    body: { forceId: s.Blue },
  }));
  await get((s) => ({ url: encounter(s, '/validate') }));
  await post(
    (s) => ({ url: encounter(s, '/clone'), body: { newName: 'Ford copy' } }),
    (b) => ({ encounterCopy: b.encounterId ?? b.encounter?.id ?? b.id }),
  );
  await remove((s) => ({
    url: `/api/encounters/${at(s.encounterCopy)}/opponent-force`,
  }));
  await remove((s) => ({ url: `/api/encounters/${at(s.encounterCopy)}` }));
  await post(
    (s) => ({ url: encounter(s, '/launch'), body: {} }),
    (b) => ({ encounterGame: b.gameSessionId }),
  );
  await post((s) => ({
    url: encounter(s, '/session'),
    body: {
      gameId: s.encounterGame,
      events: gameEvents(s.encounterGame, s.encounter),
    },
  }));

  // Custom units, their versions, export and import.
  let unit;
  await get(fixed('/api/units?id=atlas-as7-d'), (b) => {
    unit = b.data;
    return {};
  });
  await post(
    fixed('/api/units/custom', {
      chassis: 'Atlas',
      variant: `Test-${suffix}`,
      data: unit,
      notes: 'first',
    }),
    (b) => ({ unit: b.id ?? b.data?.id }),
  );
  const custom = (side, rest = '') =>
    `/api/units/custom/${at(side.unit)}${rest}`;
  await put((s) => ({
    url: custom(s),
    body: { data: { ...unit, notes: 'changed' }, notes: 'second' },
  }));
  await get((s) => ({ url: custom(s, '/export') }));
  await post((s) => ({ url: custom(s, '/revert/1'), body: { notes: 'back' } }));
  await post(
    fixed('/api/units/custom/suggest-name', {
      chassis: 'Atlas',
      variant: `Test-${suffix}`,
    }),
  );
  await post(
    fixed('/api/units/import', {
      ...unit,
      chassis: 'Atlas',
      model: `Import-${suffix}`,
      variant: `Import-${suffix}`,
    }),
    (b) => ({ imported: b.unitId ?? b.id }),
  );
  await remove((s) => ({ url: `/api/units/custom/${at(s.imported)}` }));

  // Vault: contacts, folders, permissions, share links, versions, signing.
  const friendCode =
    suffix === 'seed' ? 'ABCD-EFGH-JKLM-NPQR' : 'BCDE-FGHJ-KLMN-PQRS';
  await post(
    fixed('/api/vault/contacts', { friendCode, nickname: 'Dana' }),
    (b) => ({ contact: b.contact?.id ?? b.id }),
  );
  await patch((s) => ({
    url: `/api/vault/contacts/${at(s.contact)}`,
    body: { nickname: 'Dee', isTrusted: true },
  }));
  const folder = (name, key) =>
    post(fixed('/api/vault/folders', { name }), (b) => ({
      [key]: b.folder?.id ?? b.id,
    }));
  await folder('Shared', 'folder');
  await folder('Old', 'oldFolder');
  const inFolder = (side, rest = '') =>
    `/api/vault/folders/${at(side.folder)}${rest}`;
  await patch((s) => ({ url: inFolder(s), body: { description: 'Ours' } }));
  await post((s) => ({
    url: inFolder(s, '/items'),
    body: { itemId: s.unit, itemType: 'unit' },
  }));
  await post((s) => ({
    url: inFolder(s, '/items'),
    body: { itemId: s.Red, itemType: 'force' },
  }));
  await remove((s) => ({
    url: `${inFolder(s, '/items')}?itemId=${at(s.Red)}&itemType=force`,
    body: { itemId: s.Red, itemType: 'force' },
  }));
  await post((s) => ({
    url: inFolder(s, '/share'),
    body: { contactFriendCode: friendCode, level: 'read' },
  }));
  await remove((s) => ({
    url: `/api/vault/folders/${at(s.oldFolder)}`,
  }));
  await post((s) => ({
    url: '/api/vault/permissions/bulk',
    body: {
      operation: 'share_items_with_contact',
      items: [{ itemId: s.unit, itemType: 'unit' }],
      contactFriendCode: friendCode,
      level: 'read',
    },
  }));
  await post((s) => ({
    url: '/api/vault/public',
    body: { type: 'item', itemId: s.unit, itemType: 'unit', level: 'read' },
  }));
  await post(
    (s) => ({
      url: '/api/vault/share',
      body: {
        scopeType: 'item',
        scopeId: s.unit,
        level: 'read',
        maxUses: 5,
        label: 'For Dana',
      },
    }),
    (b) => ({
      link: b.link?.id ?? b.id,
      linkToken: b.link?.token ?? b.token,
    }),
  );
  await patch((s) => ({
    url: `/api/vault/share/${at(s.link)}`,
    body: { label: 'For Dee' },
  }));
  await post((s) => ({
    url: '/api/vault/share/redeem',
    body: { token: s.linkToken },
  }));
  await post((s) => ({
    url: '/api/vault/sign',
    body: {
      password: PASSWORD,
      contentType: 'unit',
      items: [{ id: s.unit, name: 'Atlas', data: unit }],
      description: 'Pack',
      tags: ['a'],
    },
  }));
  for (const text of ['one', 'two'])
    await post(
      (s) => ({
        url: '/api/vault/versions',
        body: {
          contentType: 'unit',
          itemId: s.unit,
          content: JSON.stringify({ text }),
          createdBy: 'Host',
          message: text,
        },
      }),
      (b) => ({ version: b.version?.id ?? b.id }),
    );
  await get((s) => ({
    url: `/api/vault/versions/diff?itemId=${at(s.unit)}&contentType=unit&from=1&to=2`,
  }));
  await post((s) => ({
    url: '/api/vault/versions/rollback',
    body: {
      itemId: s.unit,
      contentType: 'unit',
      version: 1,
      createdBy: 'Host',
    },
  }));
  await post(fixed('/api/vault/sync', {}));

  // Saved replays and battle reports.
  const game = `replay-${suffix}`;
  await post(
    fixed('/api/replay-library/quick', {
      gameId: game,
      events: gameEvents(game),
      winner: 'player',
      aiVariant: 'default',
      bvTotal: 1000,
    }),
  );
  await post((s) => ({
    url: '/api/replay-library/encounter',
    body: {
      gameId: s.encounterGame,
      events: gameEvents(s.encounterGame, s.encounter, true),
      winner: null,
      encounterId: s.encounter,
      encounterName: 'Ford',
      templateType: 'duel',
      playerForceSummary: 'Red',
      opponentSummary: 'Blue',
    },
  }));
  const report = `report-${suffix}`;
  await post(
    fixed('/api/matches', {
      version: 1,
      matchId: report,
      winner: 'player',
      reason: 'destruction',
      turnCount: 3,
      units: [],
      mvpUnitId: null,
      log: [],
    }),
  );

  // Campaigns.
  const campaignBodyFor = (id) => ({
    ...campaign.body,
    id,
    rosterProjection: { ...campaign.body.rosterProjection, campaignId: id },
  });
  const campaignId = `campaign-${suffix}`;
  const envelope = {
    campaignId,
    schemaVersion: campaign.schemaVersion,
    savedAt: campaign.savedAt,
    originDeviceId: campaign.originDeviceId,
    instanceId: campaign.instanceId,
    authority: campaign.authority,
    body: campaignBodyFor(campaignId),
  };
  await post(fixed(`/api/campaigns/${campaignId}/adopt`, { envelope }));
  await get(fixed(`/api/campaigns/${campaignId}`), (b) => ({
    campaignVersion: b.version,
  }));
  await put((s) => ({
    url: `/api/campaigns/${campaignId}`,
    body: { baseVersion: s.campaignVersion ?? 0, envelope },
  }));
  await put(
    fixed(`/api/campaigns/${campaignId}-2`, {
      baseVersion: 0,
      envelope: {
        ...envelope,
        campaignId: `${campaignId}-2`,
        body: campaignBodyFor(`${campaignId}-2`),
      },
    }),
  );
  await remove(fixed(`/api/campaigns/${campaignId}-2`));
  await post((s) => ({
    url: `/api/campaigns/${campaignId}/grants`,
    headers: auth(s),
    body: {
      participantId: guest.playerId,
      issuerPublicKey: issuerKey(s.token),
      scopes: ['campaign'],
      expiresAt: LATER,
    },
  }));
  await get((s) => ({
    url: `/api/campaigns/${campaignId}/grants`,
    headers: auth(s),
  }));

  // A solo campaign: its owner is known by a cookie the server sets.
  const solo = `/api/campaigns/solo-${suffix}/solo`;
  await post(fixed(solo, { kind: 'Begin' }), (_body, headers) => ({
    soloCookie: headers['set-cookie'][0].split(';')[0],
  }));
  const owner = (s) => ({ cookie: `other=1; ${s.soloCookie}` });
  await post((s) => ({
    url: solo,
    headers: owner(s),
    body: {
      kind: 'Create',
      enrollment: {
        name: `Solo ${suffix}`,
        description: '',
        campaignType: 'mercenary',
        selectedPreset: 'standard',
        selectedUnits: [
          {
            id: 'unit-1',
            unitRef: 'locust-lct-1v',
            unitSource: 'canonical',
            name: 'Locust LCT-1V',
            tonnage: 20,
          },
        ],
        selectedPilots: [{ id: 'pilot-1', name: 'Eve' }],
        pilotAssignments: { 'unit-1': 'pilot-1' },
        selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
      },
    },
  }));
  await get(fixed(solo, undefined, { cookie: 'mekstation-solo=wrong' }));

  // The co-op session of a campaign, then a command from its host.
  await post(
    (s) => ({
      url: '/api/multiplayer/matches',
      headers: auth(s),
      body: {
        config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
        displayName: 'Host',
        layout: '1v1',
        hostSeatKind: 'human',
        coopCampaign: {
          campaignId,
          arbitrationMode: 'host-review',
          state: {
            campaignId,
            day: 0,
            balance: 1000,
            rosterUnits: {},
            forceUnits: {},
            pilots: {},
            contracts: {},
            factionStanding: {},
            salvagePool: 0,
          },
        },
      },
    }),
    (b) => ({ session: b.matchId }),
  );
  await post((s) => ({
    url: `/api/campaigns/${campaignId}/commands`,
    headers: auth(s),
    body: {
      commandId: `command-${suffix}`,
      intent: {
        kind: 'AdvanceDay',
        campaignId,
        intentId: `intent-${suffix}`,
        payload: { days: 1 },
      },
    },
  }));
  await get((s) => ({
    url: `/api/campaigns/${campaignId}/activity?sessionId=${at(s.session)}&participantId=${at(s.playerId)}`,
    headers: auth(s),
  }));
  await remove((s) => ({
    url: `/api/multiplayer/matches/${at(s.session)}`,
    headers: auth(s),
  }));

  // A match lobby over HTTP; the socket part is compare-servers-match.mjs.
  await post(
    (s) => ({
      url: '/api/multiplayer/matches',
      headers: auth(s),
      body: {
        config: { mapRadius: 4, turnLimit: 5 },
        displayName: 'Host',
        playerIds: [s.playerId],
        layout: '1v1',
      },
    }),
    (b) => ({ match: b.matchId, room: b.roomCode }),
  );
  await post((s) => ({
    url: `/api/multiplayer/matches/${at(s.match)}/spectate`,
    headers: bearer(guest.wireToken),
    body: {},
  }));
  await post(
    (s) => ({
      url: '/api/multiplayer/matches',
      headers: auth(s),
      body: {
        config: { mapRadius: 4, turnLimit: 5 },
        displayName: 'Host',
        playerIds: [s.playerId],
        layout: '1v1',
      },
    }),
    (b) => ({ closed: b.matchId }),
  );
  await remove((s) => ({
    url: `/api/multiplayer/matches/${at(s.closed)}`,
    headers: auth(s),
  }));

  // Deletes last, so the reads above had something to find.
  if (suffix !== 'seed') {
    await remove(fixed(`/api/campaigns/${campaignId}`));
    await remove((s) => ({ url: `/api/vault/share/${at(s.link)}` }));
    await remove((s) => ({ url: `/api/vault/versions/${at(s.version)}` }));
    await remove((s) => ({ url: `/api/vault/contacts/${at(s.contact)}` }));
    await remove((s) => ({
      url: inFolder(s, `/share?contactFriendCode=${friendCode}`),
      body: { contactFriendCode: friendCode },
    }));
    await remove((s) => ({
      url: `/api/vault/public?type=item&itemId=${at(s.unit)}&itemType=unit`,
      body: { type: 'item', itemId: s.unit, itemType: 'unit' },
    }));
    await remove((s) => ({
      url: `/api/vault/shared/mine/${at(s.unit)}`,
    }));
    await remove((s) => ({ url: custom(s) }));
    await remove((s) => ({ url: encounter(s) }));
    await remove((s) => ({ url: `/api/pilots/${at(s.Clara)}` }));
  }
  for (const side of sides)
    Object.assign(side, { campaignId, report, game, guest });
  return ids;
}

/** Every route's GET, on the seeded data. Both answers must be the same. */
export function readRequests(ids) {
  const auth = bearer(ids.token);
  const guest = bearer(ids.guest.wireToken);
  const e = at(ids.encounter);
  const u = at(ids.unit);
  const c = ids.campaignId;
  const f = at(ids.folder);
  const m = at(ids.match);
  const get = (url, headers) => ({ url, headers });
  return [
    get('/api/health'),
    ...[
      'battlemechs',
      'vehicles',
      'aerospace',
      'battlearmor',
      'infantry',
      'protomechs',
      'capital',
      'nonsense',
    ].map((family) => get(`/api/units?family=${family}`)),
    get('/api/units'),
    get('/api/units?id=atlas-as7-d'),
    get('/api/units?id=no-such-unit'),
    get('/api/units?techBase=CLAN&era=CLAN_INVASION'),
    get('/api/units?id=a&id=b'),
    get('/api/catalog'),
    get('/api/catalog?q=atlas&limit=5'),
    get('/api/catalog?limit=nonsense'),
    get('/api/chassis?id=atlas'),
    get('/api/chassis?id=Atlas'),
    get('/api/chassis'),
    get('/api/equipment'),
    get('/api/equipment?id=medium-laser'),
    get('/api/equipment?search=ppc'),
    get('/api/equipment/catalog'),
    get('/api/equipment/catalog?type=weapon&search=laser'),
    get('/api/equipment/filters'),
    ...[
      'categories',
      'equipment_categories',
      'equipment_eras',
      'equipment_tech_bases',
      'unit_eras',
      'unit_tech_bases',
      'unit_weight_classes',
    ].map((name) => get(`/api/meta/${name}`)),
    get('/api/units/custom'),
    get('/api/units/custom/combat-catalog'),
    get(`/api/units/custom/${u}`),
    get(`/api/units/custom/${u}/eligibility`),
    get(`/api/units/custom/${u}/export`),
    get(`/api/units/custom/${u}/export?format=mtf`),
    get(`/api/units/custom/${u}/versions`),
    get(`/api/units/custom/${u}/versions/1`),
    get(`/api/units/custom/${u}/versions/99`),
    get('/api/pilots'),
    get(`/api/pilots/${at(ids.Anna)}`),
    get('/api/forces'),
    get(`/api/forces/${at(ids.Red)}`),
    get(`/api/forces/${at(ids.Red)}/validate`),
    get('/api/encounters'),
    get(`/api/encounters/${e}`),
    get(`/api/encounters/${e}/validate`),
    get(`/api/encounters/${e}/battle-rules?campaignId=${c}`),
    get('/api/vault/identity'),
    get('/api/vault/contacts'),
    get('/api/vault/folders'),
    get(`/api/vault/folders/${f}`),
    get(`/api/vault/folders/${f}/items`),
    get(`/api/vault/folders/${f}/share`),
    get('/api/vault/public'),
    get('/api/vault/shared'),
    get('/api/vault/share'),
    get(`/api/vault/share/${at(ids.link)}`),
    get(`/api/vault/versions?itemId=${u}&contentType=unit`),
    get(`/api/vault/versions/${at(ids.version)}`),
    get(`/api/vault/versions/diff?itemId=${u}&contentType=unit&from=1&to=2`),
    get('/api/replay-library'),
    get(`/api/replay-library/quick/${ids.game}`),
    get(`/api/replay-library/encounter/${at(ids.encounterGame)}`),
    get(`/api/replay-library/quick/no-such-game`),
    get(`/api/replay-library/quick/..%2F..%2Fetc`),
    get(`/api/matches/${ids.report}`),
    get(`/api/matches/no-such-report`),
    ...['head', 'timeline', 'export', 'private-preview'].flatMap((name) => [
      get(`/api/matches/${m}/${name}`, auth),
      get(`/api/matches/${m}/${name}`),
    ]),
    get('/api/campaigns'),
    get(`/api/campaigns/${c}`),
    get('/api/campaigns/no-such-campaign'),
    ...['head', 'activity', 'grants', 'replica-sync', 'solo'].flatMap(
      (name) => [
        get(`/api/campaigns/${c}/${name}`, auth),
        get(`/api/campaigns/${c}/${name}`),
      ],
    ),
    get(
      `/api/campaigns/${c}/assigned-design?unitId=${campaign.body.rosterProjection.units[0].unitId}`,
    ),
    // A new solo campaign draws random offers, so its page is read here only.
    get('/api/campaigns/solo-seed/solo', { cookie: ids.soloCookie }),
    get('/api/multiplayer/auth/local-seats'),
    get('/api/multiplayer/lobbies', auth),
    get('/api/multiplayer/lobbies?include=active', auth),
    get(`/api/multiplayer/invites/${ids.room}`),
    get(`/api/multiplayer/invites/${ids.room}?campaignIdentity=1`, auth),
    get(`/api/multiplayer/matches/${m}`, auth),
    get(`/api/multiplayer/matches/${m}`, guest),
    ...testRouteRequests(),
  ];
}

/** The browser-test routes: refused unless the server runs in test mode. */
export function testRouteRequests() {
  return [
    ...['fault', 'performance-probe', 'token-ttl', 'vault-identity'].map(
      (name) => ({ url: `/api/e2e/${name}?runId=compare&matchId=x` }),
    ),
    { url: '/api/e2e/token-ttl?runId=other' },
    {
      method: 'POST',
      url: '/api/e2e/token-ttl',
      body: { runId: 'compare', ttlMs: 60_000 },
    },
  ];
}

/** Requests a server must refuse, and the edges of HTTP itself. */
export function refusalRequests(ids) {
  const c = ids.campaignId;
  const json = { 'content-type': 'application/json' };
  const evil = { origin: 'https://evil.example' };
  const big = (bytes) => JSON.stringify({ text: 'x'.repeat(bytes) });
  const routes = [
    '/api/pilots',
    '/api/forces',
    '/api/units/custom',
    '/api/vault/identity',
    '/api/multiplayer/matches',
    '/api/matches',
    `/api/campaigns/${c}/commands`,
  ];
  const guestToken = ids.guest.wireToken;
  const decoded = JSON.parse(Buffer.from(guestToken, 'base64').toString());
  const altered = Buffer.from(
    JSON.stringify({ ...decoded, playerId: 'pid_someone' }),
  ).toString('base64');
  const expired = Buffer.from(
    JSON.stringify({ ...decoded, expiresAt: '2020-01-01T00:00:00.000Z' }),
  ).toString('base64');
  return [
    ...routes.flatMap((url) => [
      { method: 'POST', url, raw: '{"a":', headers: json },
      { method: 'POST', url, raw: '', headers: json },
      { method: 'POST', url, raw: '[1]', headers: json },
      {
        method: 'POST',
        url,
        raw: 'a=1&b=2',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
      {
        method: 'POST',
        url,
        raw: 'plain',
        headers: { 'content-type': 'text/plain' },
      },
      {
        method: 'POST',
        url,
        raw: '{}',
        headers: { 'content-type': 'nonsense' },
      },
      { method: 'PATCH', url, body: {} },
      { method: 'OPTIONS', url },
      { method: 'HEAD', url },
      { method: 'POST', url, body: {}, headers: evil },
    ]),
    {
      method: 'POST',
      url: '/api/pilots',
      raw: big(1024 * 1024 + 1),
      name: '/api/pilots over 1 MB',
    },
    {
      method: 'POST',
      url: '/api/pilots',
      raw: big(1000 * 1000),
      name: '/api/pilots under 1 MB',
    },
    {
      method: 'POST',
      url: '/api/multiplayer/auth/local-seats',
      raw: big(9000),
      name: 'local-seats over 8 kB',
    },
    {
      method: 'POST',
      url: '/api/matches',
      raw: big(2 * 1024 * 1024),
      name: '/api/matches at 2 MB',
    },
    {
      method: 'POST',
      url: '/api/matches',
      raw: big(17 * 1024 * 1024),
      name: '/api/matches over 16 MB',
    },
    {
      method: 'POST',
      url: '/api/replay-library/quick',
      raw: big(17 * 1024 * 1024),
      name: 'replay-library/quick over 16 MB',
    },
    // Same-host rule.
    { url: '/api/health', headers: { host: 'evil.example' } },
    { url: '/api/campaigns', headers: evil },
    { url: '/api/campaigns', headers: { origin: 'null' } },
    { url: '/api/campaigns', headers: { 'sec-fetch-site': 'cross-site' } },
    { url: '/api/campaigns', headers: { origin: 'http://127.0.0.1:{port}' } },
    { url: '/api/campaigns', headers: { origin: 'http://127.0.0.1:1' } },
    // Credentials.
    ...[
      undefined,
      'Bearer',
      'Bearer nonsense',
      `Bearer ${altered}`,
      `Bearer ${expired}`,
      `Basic ${guestToken}`,
    ].flatMap((authorization) => [
      {
        url: '/api/multiplayer/lobbies',
        headers: authorization ? { authorization } : {},
      },
      {
        method: 'POST',
        url: '/api/multiplayer/matches',
        body: { layout: '1v1' },
        headers: authorization ? { authorization } : {},
      },
      {
        method: 'POST',
        url: `/api/campaigns/${c}/grants`,
        body: {},
        headers: authorization ? { authorization } : {},
      },
    ]),
    {
      method: 'POST',
      url: '/api/vault/identity/unlock',
      body: { password: 'wrong' },
    },
    {
      method: 'POST',
      url: '/api/multiplayer/auth/token',
      body: { password: 'wrong' },
    },
    // Bodies the campaign and match routes check beyond the credential.
    ...[
      'launch-authority',
      'rewind-preview',
      'replica-sync',
      'adopt',
      'battle-rules',
      'solo',
    ].map((name) => ({
      method: 'POST',
      url: `/api/campaigns/${c}/${name}`,
      body: { missionId: 'x' },
      headers: bearer(guestToken),
    })),
    { method: 'POST', url: '/api/campaigns/redeem', body: { token: {} } },
    ...['rewind-preview', 'rewind-commit'].map((name) => ({
      method: 'POST',
      url: `/api/matches/${at(ids.match)}/${name}`,
      body: { targetRevision: 1 },
      headers: bearer(guestToken),
    })),
    {
      method: 'POST',
      url: `/api/encounters/${at(ids.encounter)}/hosted-link`,
      body: {},
      headers: bearer(guestToken),
    },
    // Paths.
    {
      url: '/api/meta/unit_eras/',
      name: 'trailing slash',
      known: 'trailing slash: same 308, without the Refresh header',
    },
    {
      url: '/api/units/custom/%zz',
      known: 'malformed path: same 400, plain text instead of the HTML page',
    },
    { url: `/api/pilots/${encodeURIComponent('no such/päilot')}` },
    { url: '/api/units?id=%zz' },
    {
      url: '/api/no-such-route',
      known: 'unknown API path: same 404, JSON instead of the HTML page',
    },
    {
      url: '/api',
      known: 'unknown API path: same 404, JSON instead of the HTML page',
    },
    { url: '/api//health', known: 'doubled slash: 404 instead of a redirect' },
    { url: '/api/health', headers: { 'accept-encoding': 'gzip' } },
    {
      url: '/api/units?family=vehicles',
      headers: { 'accept-encoding': 'gzip' },
      known: 'gzip: the server without Next answers uncompressed',
    },
    { url: '/', known: 'pages: only the app has them' },
  ];
}
