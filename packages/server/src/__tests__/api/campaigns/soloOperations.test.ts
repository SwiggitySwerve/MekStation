import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import {
  withSoloDatabase,
  defaults,
  restart,
  setupSolo,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  enrollSeededCompany,
  twoUnitCompany,
  operationSettings,
  saveProgress,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { loadSoloBattle } from '@/lib/campaign/battle/soloEncounter';
import { SOLO_CAMPAIGN_CODE } from '@/lib/campaign/soloRoutes';
import legacy from '@/pages/api/campaigns/[id]';
import assignedDesign from '@/pages/api/campaigns/[id]/assigned-design';
import handler from '@/pages/api/campaigns/[id]/solo';
import {
  readCampaign,
  listCampaignSummaries,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { GameStatus } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { deriveState } from '@/utils/gameplay/gameState';

// The market's own rolls, unless a test sends its offers somewhere.
let mockOfferSystem: string | undefined;
jest.mock('@/lib/campaign/contractMarket', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/contractMarket')
  >('@/lib/campaign/contractMarket');
  return {
    ...actual,
    generateAtBContracts: (
      ...args: Parameters<typeof actual.generateAtBContracts>
    ) =>
      actual
        .generateAtBContracts(...args)
        .map((contract) =>
          mockOfferSystem
            ? { ...contract, systemId: mockOfferSystem }
            : contract,
        ),
  };
});
afterEach(() => {
  mockOfferSystem = undefined;
});

withSoloDatabase();
const id = 'campaign-http';
const headers = {
  host: 'localhost:3600',
  origin: 'http://localhost:3600',
  'content-type': 'application/json',
};
type Route = (req: NextApiRequest, res: NextApiResponse) => unknown;
async function call(
  body?: object,
  credential?: string,
  query: Record<string, string> = { id },
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    headers?: Record<string, string>;
    route?: Route;
    /** Only the reply to the owner's own question holds the credential. */
    mayHoldCredential?: boolean;
  } = {},
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: options.method ?? (body ? 'POST' : 'GET'),
    query,
    headers: { ...headers, ...options.headers },
    cookies: credential ? { 'mekstation-solo': credential } : {},
    body: body as never,
  });
  await (options.route ?? handler)(req, res);
  const data = res._getData();
  if (credential && !options.mayHoldCredential)
    expect(String(data)).not.toContain(credential);
  return {
    status: res.statusCode,
    body: data ? JSON.parse(data) : null,
    cookie: res.getHeader('Set-Cookie'),
    cache: res.getHeader('Cache-Control'),
  };
}
const enrollment = () => ({ kind: 'Create', enrollment: twoUnitCompany() });
async function begin() {
  const preflight = await call({ kind: 'Begin' });
  expect(preflight).toMatchObject({
    status: 200,
    body: { campaignId: id },
    cache: 'private, no-store',
  });
  const cookie = String(preflight.cookie);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Strict');
  expect(cookie).toContain('Path=/api/campaigns/campaign-http/solo;');
  expect(cookie).toMatch(/Max-Age=[1-9]/);
  const credential = cookie.match(/^mekstation-solo=([a-f0-9]{64});/)?.[1];
  expect(credential).toBeDefined();
  expect(JSON.stringify(preflight.body)).not.toContain(credential);
  return credential!;
}
async function create() {
  const credential = await begin();
  expect(await call(enrollment(), credential)).toMatchObject({
    status: 200,
    body: { campaignId: id },
    cache: 'private, no-store',
  });
  return credential;
}
/** The same company with fixed dice, so the hiring list is always the same. */
async function createSeeded() {
  const credential = await begin();
  enrollSeededCompany(
    { campaignId: id, credential },
    'journal',
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: '3025-01-01T00:00:00.000Z', rngSeed: 1 },
  );
  return credential;
}
it('checks the entry guard, JSON, verb, query, production access and command shape before a write', async () => {
  expect(
    (
      await call(
        { kind: 'Begin' },
        undefined,
        { id },
        { headers: { origin: 'https://other.invalid' } },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await call(
        { kind: 'Begin' },
        undefined,
        { id },
        { headers: { 'content-type': 'text/plain' } },
      )
    ).status,
  ).toBe(415);
  expect(
    (await call({ kind: 'Begin' }, undefined, { id }, { method: 'DELETE' }))
      .status,
  ).toBe(405);
  expect(
    (await call({ kind: 'Begin' }, undefined, { id: '../../elsewhere' }))
      .status,
  ).toBe(400);
  expect(
    (await call({ kind: 'Begin' }, undefined, { id, credential: 'x' })).status,
  ).toBe(400);
  expect((await call({ kind: 'Begin', authority: 'source' })).status).toBe(400);
  expect((await call(enrollment())).status).toBe(403);
  expect((await call()).status).toBe(403);
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    NODE_ENV: 'production',
  });
  try {
    await begin();
    expect((await call()).status).toBe(403);
  } finally {
    env.restore();
  }
  expect(readCampaign(id).kind).toBe('not_found');
});
it('binds one owner before a dropped creation response, protects ordinary saves and rejects cookie reuse on another campaign', async () => {
  const credential = await create();
  restart();
  // The same credential again, never a new one.
  expect((await call({ kind: 'Begin' }, credential)).cookie).toMatch(
    `mekstation-solo=${credential};`,
  );
  expect((await call(enrollment(), credential)).status).toBe(200);
  expect(getPilotRepository().list()).toHaveLength(3);
  expect(listCampaignSummaries().summaries[0].solo).toEqual({
    personnel: 3,
    forces: 1,
    missions: 0,
  });
  const desk = (await call(undefined, credential)).body.desk;
  expect(desk.name).toBe('Red Thunder');
  expect(desk.head.kind).toBe('head');
  expect(
    (
      await call(
        { ...enrollment(), enrollment: { ...twoUnitCompany(), name: 'Other' } },
        credential,
      )
    ).status,
  ).toBe(409);
  expect((await call(undefined, credential, { id: 'other' })).status).toBe(403);
  for (const attack of [undefined, { kind: 'Begin' }, enrollment()]) {
    const result = await call(attack, 'a'.repeat(64));
    expect(result.status).toBe(403);
    expect(result.cookie).toBeUndefined();
    expect(JSON.stringify(result.body)).not.toContain('Red Thunder');
  }
  for (const method of ['GET', 'PUT', 'DELETE'] as const) {
    const response = await call(
      undefined,
      credential,
      { id },
      { method, route: legacy },
    );
    expect(response.status).toBe(403);
    expect(response.body).not.toHaveProperty('current');
    expect(response.body.code).toBe(SOLO_CAMPAIGN_CODE);
  }
  const design = await call(
    undefined,
    credential,
    { id, unitId: 'alpha', unitRef: 'atlas-as7-d' },
    { route: assignedDesign },
  );
  expect(design.status).toBe(403);
  expect(design.body).not.toHaveProperty('design');
  expect((await call(undefined, credential)).body.desk).toEqual(desk);
});
it('sends the proven owner the cookie Begin issued again, and nobody else any', async () => {
  const issued = (await call({ kind: 'Begin' })).cookie;
  const credential = String(issued)
    .slice('mekstation-solo='.length)
    .split(';')[0]!;
  // No workspace yet, so nothing has proven this credential.
  expect((await call(undefined, credential)).cookie).toBeUndefined();
  expect((await call(enrollment(), credential)).cookie).toBeUndefined();
  restart();
  for (const body of [undefined, enrollment(), { kind: 'Begin' }]) {
    const result = await call(body, credential);
    expect(result.status).toBe(200);
    expect(result.cookie).toBe(issued);
  }

  const other = { ...twoUnitCompany(), name: 'Other' };
  const refusals = [
    [403, await call(undefined, 'a'.repeat(64))],
    [403, await call(enrollment(), 'a'.repeat(64))],
    [403, await call({ kind: 'Begin' }, 'a'.repeat(64))],
    [403, await call()],
    [403, await call(enrollment())],
    [403, await call(undefined, 'not-a-credential')],
    [400, await call({ kind: 'Begin', authority: 'source' }, credential)],
    [404, await call(undefined, credential, { id, matchId: 'no-battle' })],
    [409, await call({ ...enrollment(), enrollment: other }, credential)],
  ] as const;
  for (const [status, result] of refusals) {
    expect(result.status).toBe(status);
    expect(result.cookie).toBeUndefined();
  }
});
it('gives the owner the sign-in for a recovery file, which signs in a browser that lost its cookie', async () => {
  const credential = await create();
  const before = readCampaign(id);
  const asked = await call({ kind: 'ReadSignIn' }, credential, undefined, {
    mayHoldCredential: true,
  });
  expect(asked).toMatchObject({
    status: 200,
    body: { campaignId: id, signIn: credential },
    cache: 'private, no-store',
  });
  restart();
  // No cookie at all, or one of somebody else.
  for (const cookie of [undefined, 'b'.repeat(64)]) {
    const signedIn = await call({ kind: 'SignIn', signIn: credential }, cookie);
    expect(signedIn).toMatchObject({ status: 200, body: { campaignId: id } });
    expect(signedIn.cookie).toBe(asked.cookie);
    expect(JSON.stringify(signedIn.body)).not.toContain(credential);
  }
  // The owner's first browser stays signed in, and nothing was written.
  expect((await call(undefined, credential)).status).toBe(200);
  expect(readCampaign(id)).toEqual(before);
});
it('gives nobody else the sign-in, and refuses a wrong one, another campaign and another site', async () => {
  const credential = await create();
  const file = { kind: 'SignIn', signIn: credential };
  const refusals = [
    [403, await call({ kind: 'ReadSignIn' })],
    [403, await call({ kind: 'ReadSignIn' }, 'a'.repeat(64))],
    [403, await call({ kind: 'SignIn', signIn: 'a'.repeat(64) })],
    // The right cookie does not make a wrong file right.
    [403, await call({ kind: 'SignIn', signIn: 'a'.repeat(64) }, credential)],
    [403, await call({ kind: 'SignIn', signIn: '' })],
    [400, await call({ kind: 'SignIn', signIn: 'a'.repeat(65) })],
    [400, await call({ kind: 'SignIn' }, credential)],
    [403, await call(file, undefined, { id: 'other' })],
    [
      403,
      await call(
        file,
        undefined,
        { id },
        { headers: { origin: 'https://other.invalid' } },
      ),
    ],
  ] as const;
  for (const [status, result] of refusals) {
    expect(result.status).toBe(status);
    expect(result.cookie).toBeUndefined();
    expect(JSON.stringify(result.body)).not.toContain(credential);
  }
  expect(readCampaign('other').kind).toBe('not_found');
});
it('keeps owned workspaces and prior records available in production without granting anonymous access', async () => {
  const credential = await create();
  setupSolo('snapshot', 'headless');
  const before = listCampaignSummaries();
  expect(before.summaries).toHaveLength(2);
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    NODE_ENV: 'production',
  });
  try {
    expect((await call(undefined, credential)).status).toBe(200);
    expect((await call()).status).toBe(403);
    expect(listCampaignSummaries()).toEqual(before);
  } finally {
    env.restore();
  }
  expect(listCampaignSummaries()).toEqual(before);
});
/** The review of the desk's first offer with its first force. */
function reviewInput(desk: ISoloOperationDesk) {
  return {
    ...operationSettings,
    expected: desk.head,
    commandId: 'review',
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
}
it('returns safe, actionable refusals when an offer expires or another tab has staged an operation', async () => {
  const credential = await create();
  const desk = (await call(undefined, credential)).body.desk;
  const input = reviewInput(desk);
  expect(
    await call(
      { kind: 'Prepare', input: { ...input, offerId: 'expired' } },
      credential,
    ),
  ).toMatchObject({
    status: 409,
    body: {
      code: 'CAMPAIGN_CHANGED',
      error: expect.stringMatching(/offers have changed/i),
    },
  });
  const staged = await call({ kind: 'Prepare', input }, credential);
  expect(staged.status).toBe(200);
  expect(
    await call(
      { kind: 'Prepare', input: { ...input, commandId: 'other' } },
      credential,
    ),
  ).toMatchObject({
    status: 409,
    body: {
      code: 'CAMPAIGN_CHANGED',
      error: expect.stringMatching(/pending deployment/i),
    },
  });
  const result = await call(
    {
      kind: 'AssignPilot',
      expected: staged.body.desk.head,
      unitId: 'alpha',
      pilotId: desk.pilots[2].pilotId,
    },
    credential,
  );
  expect(result).toMatchObject({
    status: 409,
    body: {
      code: 'CAMPAIGN_CHANGED',
      error: expect.stringMatching(/pending deployment/i),
    },
  });
  expect((await call(undefined, credential)).body.desk).toEqual(
    staged.body.desk,
  );
});
it('refuses a desk opened before the offers of its day changed, and shows the new ones', async () => {
  const credential = await create();
  const desk = (await call(undefined, credential)).body.desk;
  // How offers were named while a name said nothing about the terms, so a
  // desk opened before an update could sign what it did not show.
  const oldName =
    'contract-' +
    hashState([id, desk.currentDate, 'solo-contracts:0', 0]).slice(0, 32);
  const refused = await call(
    {
      kind: 'Prepare',
      input: {
        ...operationSettings,
        expected: desk.head,
        commandId: 'review',
        offerId: oldName,
        forceId: desk.forces[0].id,
      },
    },
    credential,
  );
  expect(refused).toMatchObject({
    status: 409,
    body: {
      code: 'CAMPAIGN_CHANGED',
      error:
        'The contract offers have changed since this page was opened. Nothing was signed. Choose from the offers shown now.',
    },
  });
  expect((await call(undefined, credential)).body.desk).toEqual(desk);
});
it('explains the actual map limit before accepting a contract, without echoing request data', async () => {
  const credential = await begin();
  const company = twoUnitCompany();
  company.selectedUnits.push({ ...company.selectedUnits[0], id: 'charlie' });
  company.pilotAssignments.charlie = 'reserve';
  expect(
    (await call({ kind: 'Create', enrollment: company }, credential)).status,
  ).toBe(200);
  const desk = (await call(undefined, credential)).body.desk;
  const input = {
    ...operationSettings,
    rosterUnitIds: ['alpha', 'bravo', 'charlie'],
    radius: 1,
    expected: desk.head,
    commandId: 'campaign-owner-private',
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
  const db = soloDatabase();
  db.exec(
    "CREATE TEMP TRIGGER no_offer_write BEFORE UPDATE ON campaigns BEGIN SELECT RAISE(ABORT,'premature write'); END",
  );
  try {
    const result = await call({ kind: 'Prepare', input }, credential);
    expect(result).toMatchObject({
      status: 422,
      body: {
        code: 'DEPLOYMENT_REFUSED',
        error:
          'Force does not fit its deployment zone. To deploy, choose at most 2 units or set the map radius to at least 2 hexes.',
      },
    });
    expect(JSON.stringify(result.body)).not.toContain(input.commandId);
    expect((await call(undefined, credential)).body.desk).toEqual(desk);
  } finally {
    db.exec('DROP TRIGGER no_offer_write');
  }
  expect(
    (
      await call(
        { kind: 'Prepare', input: { ...input, radius: 2 } },
        credential,
      )
    ).status,
  ).toBe(200);
});
it('says why a tank cannot be sent into vacuum, and prepares nothing', async () => {
  const credential = await begin();
  const company = twoUnitCompany();
  const tank = {
    id: 'alpha',
    unitRef: 'vehicles:scorpion-light-tank',
    name: 'Scorpion Light Tank',
    tonnage: 25,
  };
  const enrolled = {
    ...company,
    selectedUnits: [tank, ...company.selectedUnits.slice(1)],
  };
  expect(
    (await call({ kind: 'Create', enrollment: enrolled }, credential)).status,
  ).toBe(200);
  const { desk } = (await call(undefined, credential)).body;
  const staged = await call(
    {
      kind: 'Prepare',
      input: {
        ...operationSettings,
        conditions: battleConditions({ atmosphere: 'vacuum' }),
        expected: desk.head,
        commandId: 'airless',
        offerId: desk.offers[0].id,
        forceId: desk.forces[0].id,
      },
    },
    credential,
  );
  expect(staged).toMatchObject({
    status: 422,
    body: {
      code: 'DEPLOYMENT_REFUSED',
      error: expect.stringMatching(
        /cannot fight in vacuum or trace air: it has no environmental sealing/,
      ),
    },
  });
  expect((await call(undefined, credential)).body.desk).toEqual(desk);
});
it('keeps internal deployment failures out of a saved review and lets the owner cancel', async () => {
  const credential = await create();
  const desk = (await call(undefined, credential)).body.desk;
  const input = reviewInput(desk);
  expect((await call({ kind: 'Prepare', input }, credential)).status).toBe(200);
  const read = jest
    .spyOn(getPilotRepository(), 'getById')
    .mockImplementationOnce(() => {
      throw new Error('private storage details');
    });
  try {
    const result = await call(undefined, credential);
    expect(read).toHaveBeenCalled();
    expect(JSON.stringify(result.body)).not.toContain(
      'private storage details',
    );
    expect(result.body.desk.operation).toMatchObject({
      kind: 'unavailable',
      launchId: 'review',
      reason: expect.stringMatching(/cancel/i),
    });
  } finally {
    read.mockRestore();
  }
  expect(
    (await call({ kind: 'Cancel', launchId: input.commandId }, credential))
      .status,
  ).toBe(200);
});
it('reviews authoritative rules, refuses stale launches, resumes and returns only player-visible state through settlement', async () => {
  const credential = await create();
  const post = (body: object) => call(body, credential);
  const desk = (await call(undefined, credential)).body.desk;
  const input = reviewInput(desk);
  expect(
    (await post({ kind: 'Prepare', input: { ...input, seed: 42 } })).status,
  ).toBe(400);
  const staged = await post({ kind: 'Prepare', input });
  expect(staged.status).toBe(200);
  const review = staged.body.desk.operation.request;
  const edit = {
    kind: 'SetHouseRules',
    commandId: 'rules',
    expected: review.expected,
    selection: defaults,
  };
  const edited = await post(edit);
  expect(edited.body.desk.rules.recorded.values.rangedPenaltyPerWound).toBe(1);
  const stale = await post({
    ...edit,
    commandId: 'another',
    selection: twoUnitCompany().selection,
  });
  expect(stale).toMatchObject({
    status: 409,
    body: {
      code: 'RULES_CONFLICT',
      current: edited.body.desk.head,
      saved: expect.objectContaining({ overrides: {} }),
    },
  });
  expect(await post({ kind: 'Launch', request: review })).toMatchObject({
    status: 409,
    body: { code: 'STALE_REVIEW' },
  });
  const request = edited.body.desk.operation.request;
  const launch = await post({ kind: 'Launch', request });
  expect(launch.status).toBe(200);
  const view = launch.body.battle;
  const matchId = view.session.id;
  const load = async () => call(undefined, credential, { id, matchId });
  expect(view.session.config.houseRules.values.rangedPenaltyPerWound).toBe(1);
  expect(view.report).toBeUndefined();
  expect((await post({ kind: 'Launch', request })).body).toEqual(launch.body);
  const proposal = {
    kind: 'Action',
    matchId,
    expectedEvents: view.expectedEvents,
    action: { kind: 'AdvancePhase' },
  };
  expect(
    (await post({ ...proposal, action: { kind: 'Concede', side: 'opponent' } }))
      .status,
  ).toBe(422);
  const played = await post(proposal);
  expect(played.body.battle.expectedEvents).toBeGreaterThan(
    view.expectedEvents,
  );
  expect((await post(proposal)).status).toBe(409);
  restart();
  expect((await load()).body).toEqual(played.body);
  expect((await post({ kind: 'Apply', matchId })).status).toBe(409);
  const end = await post({
    kind: 'Simulate',
    matchId,
    expectedEvents: played.body.battle.expectedEvents,
  });
  expect(end.status).toBe(200);
  const final = end.body.battle;
  expect(final.session.currentState.status).toBe(GameStatus.Completed);
  expect(final.report.matchId).toBe(matchId);
  expect(final.report).not.toHaveProperty('log');
  const real = loadSoloBattle({ campaignId: id, credential }, matchId);
  expect(final.openingState).toEqual(
    JSON.parse(
      JSON.stringify(deriveState(matchId, real.session.events.slice(0, 1))),
    ),
  );
  for (const data of [launch, played, end, await load()]) {
    expect(data.cache).toBe('private, no-store');
    expect(JSON.stringify(data.body)).not.toMatch(
      /"(seed|diceState|unitManifest|commands|opponentAdapted|credential|rolls)":/,
    );
  }
  expect((await post({ kind: 'Apply', matchId, payment: 9000 })).status).toBe(
    400,
  );
  soloDatabase().exec(
    "CREATE TEMP TRIGGER fail_apply BEFORE INSERT ON solo_battle_receipts BEGIN SELECT RAISE(ABORT,'private database detail'); END",
  );
  const interrupted = await post({ kind: 'Apply', matchId });
  expect(interrupted.status).toBe(500);
  expect(JSON.stringify(interrupted.body)).not.toContain(
    'private database detail',
  );
  expect((await load()).body.battle.receipt).toBeUndefined();
  restart();
  const applied = await post({ kind: 'Apply', matchId });
  expect(applied.status).toBe(200);
  expect(applied.body.receipt.matchId).toBe(matchId);
  restart();
  expect((await post({ kind: 'Apply', matchId })).body).toEqual(applied.body);
  expect((await load()).body.battle).toEqual({
    ...final,
    receipt: applied.body.receipt,
  });
  const refreshed = (await call(undefined, credential)).body.desk;
  expect(refreshed.receipts).toEqual([applied.body.receipt]);
  expect(
    refreshed.pilots.map(
      (p: { campaignMissions: number }) => p.campaignMissions,
    ),
  ).toEqual([0, 1, 0]);
});
it('accepts only owner proposals to seat a reserve, refreshes both mirrors and rejects a stale replacement', async () => {
  const credential = await create();
  const desk = (await call(undefined, credential)).body.desk;
  const pilotId = desk.pilots[2].pilotId;
  const unitId = desk.units[0].unit.unitId;
  const proposal = {
    kind: 'AssignPilot',
    expected: desk.head,
    unitId,
    pilotId,
  };
  expect((await call(proposal, '1'.repeat(64))).status).toBe(403);
  expect((await call({ ...proposal, xp: 88 }, credential)).status).toBe(400);
  const assigned = await call(proposal, credential);
  expect(assigned.status).toBe(200);
  const next = assigned.body.desk;
  expect(next.units[0].unit.pilotId).toBe(pilotId);
  expect(next.pilots[2].assignedUnitId).toBe(unitId);
  expect(next.pilots[1].assignedUnitId).toBeUndefined();
  expect(next.head).not.toEqual(desk.head);
  expect(
    (await call({ ...proposal, pilotId: desk.pilots[1].pilotId }, credential))
      .status,
  ).toBe(409);
  restart();
  expect((await call(proposal, credential)).body.desk).toEqual(next);
});
it('accepts only the owner’s current quote and authenticates retries after a lost reply', async () => {
  const credential = await create();
  const desk: ISoloOperationDesk = (await call(undefined, credential)).body
    .desk;
  const reserve = desk.pilots[2].pilotId;
  const choices = desk.recovery!.filter((row) => row.pilotId === reserve);
  const practice = choices.find(
    (row) => row.kind === 'practice' && row.days === 1,
  )!;
  const training = choices.find((row) => row.kind === 'train')!;
  const proposal = {
    kind: 'Recover',
    expected: desk.head,
    quoteId: practice.id,
  };
  const refused = { ...proposal, quoteId: training.id };
  expect(
    await call({ ...proposal, cost: 0, days: 0 }, credential),
  ).toMatchObject({ status: 400 });
  expect(await call(refused, credential)).toMatchObject({
    status: 422,
    body: { code: 'RECOVERY_REFUSED' },
    cache: 'private, no-store',
  });
  expect((await call(undefined, credential)).body.desk).toEqual(desk);
  const paid = await call(proposal, credential);
  expect(paid).toMatchObject({ status: 200, cache: 'private, no-store' });
  expect(paid.body.desk.balance).toBe(
    desk.balance - practice.cost - practice.upkeep,
  );
  expect(paid.body.desk.currentDate).toBe(practice.endsOn);
  restart();
  expect(await call(proposal, 'a'.repeat(64))).toMatchObject({
    status: 403,
    body: { code: 'OWNER_REQUIRED' },
  });
  expect(await call(refused, credential)).toMatchObject({ status: 409 });
  expect((await call(proposal, credential)).body).toEqual(paid.body);
  expect((await call(undefined, credential)).body.desk).toEqual(paid.body.desk);
});

it('can withdraw an unlaunched order and continue with the same roster', async () => {
  const credential = await create();
  const desk = (await call(undefined, credential)).body.desk;
  const input = reviewInput(desk);
  const staged = await call({ kind: 'Prepare', input }, credential);
  expect(staged.body.desk.operation.kind).toBe('review');
  const result = await call(
    { kind: 'Cancel', launchId: input.commandId },
    credential,
  );
  expect(result.body.desk).toMatchObject({
    operation: null,
    units: desk.units,
    pilots: desk.pilots,
    missions: [],
  });
});
it('hires by offer id alone, and tells the owner why an offer is refused', async () => {
  const credential = await createSeeded();
  const desk: ISoloOperationDesk = (await call(undefined, credential)).body
    .desk;
  const [offer] = desk.hiring!;
  const proposal = { kind: 'Hire', expected: desk.head, offerId: offer.id };
  expect(await call({ ...proposal, hireCost: 0 }, credential)).toMatchObject({
    status: 400,
  });
  expect(
    await call({ ...proposal, offerId: 'nobody' }, credential),
  ).toMatchObject({
    status: 422,
    body: { code: 'HIRING_REFUSED', error: 'Offer not found' },
  });
  expect((await call(undefined, credential)).body.desk).toEqual(desk);
  const hired = await call(proposal, credential);
  expect(hired.body.desk.balance).toBe(desk.balance - offer.hireCost);
  restart();
  expect((await call(proposal, credential)).body.desk).toEqual(hired.body.desk);
});

it('tells the owner why a recruit of another trade cannot take a Mech', async () => {
  const credential = await createSeeded();
  const desk: ISoloOperationDesk = (await call(undefined, credential)).body
    .desk;
  const other = desk.hiring!.find((offer) => offer.role !== 'Pilot')!;
  const hired: ISoloOperationDesk = (
    await call(
      { kind: 'Hire', expected: desk.head, offerId: other.id },
      credential,
    )
  ).body.desk;
  const [{ unit }] = hired.units;
  expect(
    await call(
      {
        kind: 'AssignPilot',
        expected: hired.head,
        unitId: unit.unitId,
        pilotId: hired.pilots.at(-1)!.pilotId,
      },
      credential,
    ),
  ).toMatchObject({
    status: 422,
    body: {
      code: 'SEAT_REFUSED',
      error: `${other.name}'s trade is ${other.role}. ${unit.unitName} needs the trade Pilot.`,
    },
  });
  expect((await call(undefined, credential)).body.desk).toEqual(hired);
});

it('calls the world of an offer by the name it has that day', async () => {
  const credential = await create();
  // Saved as Adhara, which is called Trip from 3040.
  mockOfferSystem = 'Adhara';
  saveProgress({ campaignId: id, credential }, (body) => ({
    ...body,
    currentDate: '3045-03-01T00:00:00.000Z',
  }));
  const desk = (await call(undefined, credential)).body.desk;
  expect(desk.offers[0].system).toBe('Trip');
  const reviewed = await call(
    { kind: 'Prepare', input: reviewInput(desk) },
    credential,
  );
  expect(reviewed.body.desk.operation.offer.system).toBe('Trip');
});

it('words the refusal of a launch on a map it cannot read', async () => {
  const credential = await create();
  const desk = (await call(undefined, credential)).body.desk;
  const input = reviewInput(desk);
  const prepared = await call({ kind: 'Prepare', input }, credential);
  const { operation } = prepared.body.desk;
  // A board with a key this version does not know.
  soloDatabase()
    .prepare(
      "UPDATE encounters SET map_config_json=json_set(map_config_json,'$.board',json('{\"later\":1}'))",
    )
    .run();
  expect(
    await call({ kind: 'Launch', request: operation.request }, credential),
  ).toMatchObject({
    status: 422,
    body: {
      code: 'DEPLOYMENT_REFUSED',
      error:
        "This version of MekStation cannot read this encounter's map. Choose another terrain or load another board.",
    },
  });
  // The desk says the same, not "reload or cancel".
  expect((await call(undefined, credential)).body.desk.operation).toMatchObject(
    {
      kind: 'unavailable',
      reason:
        "This version of MekStation cannot read this encounter's map. Choose another terrain or load another board.",
    },
  );
});
