/**
 * A page that goes away never reads the answer. Reopen the campaign in fresh
 * stores with only the browser storage and the server left. The campaign route
 * counts versions. The pilot charges go through the real routes and SQLite.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { applyPreset } from '@/lib/campaign/presetService';
import trainCommandSkill from '@/pages/api/pilots/[id]/train-command-skill';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import {
  callPilotHandler,
  createVaultPilot,
  holdPilotRequests,
  serve,
  serverPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import {
  battleRosterEntry,
  resetDayWorld,
} from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import {
  fakeServer,
  openWindow,
  rows,
  server,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import {
  learnTrade,
  trainTradeSkill,
  trainCommandSkill as train,
} from '@/stores/campaign/campaignPersonnelActions';
import { buyEdge } from '@/stores/campaign/doctorActions';
import {
  keepTraining,
  paymentRequest,
} from '@/stores/campaign/pendingPilotTraining';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import {
  campaignDateFrom,
  DEFAULT_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const never = () => new Promise<Response>(() => undefined);
const settle = () => jest.advanceTimersByTimeAsync(0);
const live = () => useCampaignStore().getState();
const roster = () => useCampaignRosterStore.getState();

let id: string;
let pilotId: string;
let cut: 'after charge' | 'before charge' | undefined;
let payment: string;
let closeWindow: (() => void) | undefined;
const originalFetch = global.fetch;

beforeEach(async () => {
  jest.useFakeTimers();
  resetDayWorld();
  localStorage.clear();
  rows.clear();
  server.down = false;
  cut = undefined;
  payment = '';
  getSQLiteService({ path: ':memory:' }).initialize();
  pilotId = createVaultPilot('Alice');
  getPilotRepository().addXp(pilotId, 100);
  usePilotStore.setState({
    pilots: [serverPilot(pilotId)!],
    vaultLoaded: true,
  });
  const held = holdPilotRequests();
  const sendPilot = global.fetch;
  global.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).startsWith('/api/pilots/'))
        return fakeServer(input, init);
      const stop = cut;
      cut = undefined;
      if (stop) payment = String(init?.body);
      if (stop === 'before charge') return never();
      void sendPilot(input, init);
      const result = await serve(held[held.length - 1]);
      return stop === 'after charge' ? never() : result;
    },
  ) as typeof fetch;
  id = live().createCampaign('Saved', 'mercenary');
  roster().initRoster(id);
  roster().addPilot(battleRosterEntry(pilotId));
  installCampaignPersistenceWiring();
  expect(
    (await useCampaignPersistenceStore.getState().saveCampaign()).status,
  ).toBe('saved');
});

afterEach(() => {
  closeWindow?.();
  closeWindow = undefined;
  global.fetch = originalFetch;
  jest.clearAllTimers();
  jest.useRealTimers();
  resetDayWorld();
});

async function reload() {
  uninstallCampaignPersistenceWiring();
  closeWindow?.();
  jest.clearAllTimers();
  const next = openWindow();
  closeWindow = next.close;
  await next.open(id);
  await settle();
  return next;
}

async function reloadHost(
  interruptEdit: boolean,
  rosterKey: 'present' | 'missing' = 'present',
) {
  await live().updateCampaign({
    coopSession: createHostCoopSession('match-1', 'ROOM01'),
  });
  if (interruptEdit) {
    jest.mocked(global.fetch).mockImplementationOnce(() => never());
    void live().updateCampaign({ name: 'New name' });
    await settle();
    expect(live().campaign?.name).toBe('New name');
  }
  expect(rows.get(id)?.body.name).toBe('Saved');
  const version = rows.get(id)!.version;
  if (rosterKey === 'missing') {
    expect(rows.get(id)?.body.rosterProjection?.pilots[0]?.pilotId).toBe(
      pilotId,
    );
    localStorage.removeItem(CAMPAIGN_ROSTER_STORE_NAME);
  }
  const next = await reload();
  expect(next.campaign.getState().campaign?.coopSession?.mode).toBe('host');
  await jest.advanceTimersByTimeAsync(10000);
  expect(rows.get(id)?.version).toBe(version);
  return next;
}

it('keeps an interrupted co-op host edit unsaved until the host saves it', async () => {
  const next = await reloadHost(true);
  expect(next.campaign.getState().campaign?.name).toBe('New name');
  expect(next.persistence.getState()).toMatchObject({
    dirty: true,
    saveState: 'idle',
    lastPersistedCampaign: { name: 'Saved' },
  });
  await next.open(id);
  expect(next.persistence.getState().dirty).toBe(true);
  expect((await next.save()).status).toBe('saved');
  expect(rows.get(id)?.body.name).toBe('New name');
  expect(next.persistence.getState().dirty).toBe(false);
});

it.each([true, false])(
  'restores a missing host roster without replacing the campaign (interrupted rename: %s)',
  async (interrupted) => {
    const next = await reloadHost(interrupted, 'missing');
    expect(next.campaign.getState().campaign?.name).toBe(
      interrupted ? 'New name' : 'Saved',
    );
    expect(next.roster.getState().pilots.map((p) => p.pilotId)).toEqual([
      pilotId,
    ]);
    expect(next.persistence.getState()).toMatchObject({
      dirty: interrupted,
      saveState: interrupted ? 'idle' : 'saved',
      lastPersistedCampaign: { name: 'Saved' },
    });
    if (interrupted) {
      expect((await next.save()).status).toBe('saved');
      expect(rows.get(id)?.body.name).toBe('New name');
      expect(
        rows.get(id)?.body.rosterProjection?.pilots.map((p) => p.pilotId),
      ).toEqual([pilotId]);
    }
  },
);

it('rolls a refused host save back to the saved row after reload', async () => {
  const next = await reloadHost(true);
  jest.mocked(global.fetch).mockRejectedValueOnce(new TypeError('offline'));
  await next.save();
  expect(next.campaign.getState().campaign?.name).toBe('Saved');
  expect(next.persistence.getState().dirty).toBe(false);
});

it('recognizes the unchanged co-op host copy on reload', async () => {
  const next = await reloadHost(false);
  expect(next.persistence.getState()).toMatchObject({
    dirty: false,
    saveState: 'saved',
  });
});

// The co-op entry page creates and saves the host before the page starts its
// roster. An older build saved no roster then; a new one saves an empty one.
async function createHostWithoutRoster(build: string) {
  roster().reset();
  const preset = CampaignPreset.STANDARD;
  const faction = CampaignType.MERCENARY;
  id = live().createCampaign(
    'Co-op Campaign',
    faction,
    applyPreset(preset, faction),
    { preset, startDate: campaignDateFrom(DEFAULT_CAMPAIGN_START) },
  );
  const saved = await useCampaignPersistenceStore.getState().saveCampaign();
  expect(saved.status).toBe('saved');
  await live().updateCampaign({
    name: 'Co-op Campaign ROOM01',
    coopSession: createHostCoopSession('ROOM01', 'match-1'),
  });
  const row = rows.get(id)!;
  expect(row.version).toBe(2);
  expect(row.body.rosterProjection).toMatchObject({ units: [], pilots: [] });
  if (build === 'older')
    rows.set(id, {
      ...row,
      body: { ...row.body, rosterProjection: undefined },
    });
}

it.each(['older', 'new'])(
  'opens a fresh co-op campaign in another window without a save before its first day (%s build)',
  async (build) => {
    await createHostWithoutRoster(build);
    const next = await reload();
    expect(next.campaign.getState().campaign?.coopSession?.mode).toBe('host');
    expect(next.roster.getState().campaignId).toBe(id);
    expect(next.persistence.getState()).toMatchObject({
      dirty: false,
      saveState: 'saved',
    });
    expect(rows.get(id)?.version).toBe(2);
  },
);

it.each(['older', 'new'])(
  'does not save a host again just because the server stamped a different time (%s build)',
  async (build) => {
    await createHostWithoutRoster(build);
    const saved = rows.get(id)!;
    rows.set(id, {
      ...saved,
      body: { ...saved.body, updatedAt: '2026-12-31T00:00:00.000Z' },
    });
    const next = await reload();
    expect(next.persistence.getState()).toMatchObject({
      dirty: false,
      saveState: 'saved',
    });
    expect(rows.get(id)?.version).toBe(2);
  },
);

it.each(['older', 'new'])(
  'takes back a refused host save after a reload (%s build)',
  async (build) => {
    await createHostWithoutRoster(build);
    roster().initRoster(id);
    roster().addPilot(battleRosterEntry(pilotId));
    const next = await reload();
    expect(next.persistence.getState().dirty).toBe(true);
    jest.mocked(global.fetch).mockRejectedValueOnce(new TypeError('offline'));
    expect((await next.save()).status).toBe('error');
    expect(next.persistence.getState().dirty).toBe(false);
    // Without a saved roster nobody can tell which people were saved, so the
    // page keeps those it opened with.
    expect(next.roster.getState().pilots).toHaveLength(
      build === 'older' ? 1 : 0,
    );
    expect(rows.get(id)?.body.rosterProjection?.pilots ?? []).toEqual([]);
  },
);

it.each(['older', 'new'])(
  'keeps the first pilot added before a host has ever saved a roster (%s build)',
  async (build) => {
    await createHostWithoutRoster(build);
    roster().initRoster(id);
    roster().addPilot(battleRosterEntry(pilotId));
    const next = await reload();
    expect(next.roster.getState().pilots[0]?.pilotId).toBe(pilotId);
    expect(next.persistence.getState().dirty).toBe(true);
    expect(rows.get(id)?.version).toBe(2);
    expect((await next.save()).status).toBe('saved');
    expect(rows.get(id)?.body.rosterProjection?.pilots[0]?.pilotId).toBe(
      pilotId,
    );
  },
);

const xp = () => serverPilot(pilotId)!.career!.xp;
const savedPilot = () => rows.get(id)!.body.rosterProjection!.pilots[0];

async function interruptTraining(
  when: NonNullable<typeof cut>,
  start = () => train(pilotId, 'leadership'),
) {
  const before = xp();
  cut = when;
  void start();
  await settle();
  expect(payment).not.toBe('');
  if (when === 'after charge') expect(xp()).toBeLessThan(before);
  else expect(xp()).toBe(before);
  expect(savedPilot().leadership).toBeUndefined();
}

it('recovers a paid level once when the reply never reaches the page', async () => {
  const before = xp();
  await interruptTraining('after charge');
  const paid = xp();
  expect(paid).toBe(before - 30);
  const [key, marker] = pendingPurchase();

  const next = await reload();
  expect(next.roster.getState().pilots[0].leadership).toBe(1);
  expect(savedPilot().leadership).toBe(1);
  expect(xp()).toBe(paid);

  expect(localStorage.getItem(key)).toBeNull();

  // The roster save arrived but its answer could have been lost too.
  const savedVersion = rows.get(id)!.version;
  localStorage.setItem(key, marker);
  const again = await reload();
  expect(again.roster.getState().pilots[0].leadership).toBe(1);
  expect(rows.get(id)!.version).toBe(savedVersion);
  expect(xp()).toBe(paid);
});

it('never charges or awards a level from a request that did not arrive', async () => {
  const before = xp();
  await interruptTraining('before charge');
  const next = await reload();
  expect(next.roster.getState().pilots[0].leadership).toBeUndefined();
  expect(savedPilot().leadership).toBeUndefined();
  expect(xp()).toBe(before);
});

function pendingPurchase(): [string, string] {
  const { purchaseId } = JSON.parse(payment) as { purchaseId: string };
  const key = Object.keys(localStorage).find((key) => key.endsWith(purchaseId));
  if (!key) throw new Error('Missing pilot training purchase');
  return [key, localStorage.getItem(key)!];
}

it('ignores an unreadable marker and refuses a changed purchase', async () => {
  await interruptTraining('after charge');
  const paid = xp();
  const [key, marker] = pendingPurchase();
  localStorage.setItem(key, '{');
  await reload();
  expect(savedPilot().leadership).toBeUndefined();
  localStorage.setItem(key, marker.replace('leadership', 'tactics'));
  const next = await reload();
  expect(next.roster.getState().pilots[0].tactics).toBeUndefined();
  expect(savedPilot().leadership).toBeUndefined();
  expect(savedPilot().tactics).toBeUndefined();
  expect(xp()).toBe(paid);
});

it('refuses the same receipt in a different campaign or for another pilot', async () => {
  await interruptTraining('after charge');
  const paid = xp();
  const request = JSON.parse(payment);
  const other = createVaultPilot('Bob');
  for (const [pilot, campaignId] of [
    [pilotId, 'elsewhere'],
    [other, id],
  ]) {
    const response = await callPilotHandler(
      trainCommandSkill,
      'POST',
      { id: pilot },
      JSON.stringify({ receipt: { ...request, campaignId } }),
    );
    expect(response.status).toBe(409);
  }
  expect(xp()).toBe(paid);
});

it('does not charge if the browser cannot keep a receipt', async () => {
  const before = xp();
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  expect(await train(pilotId, 'leadership')).toMatchObject({ applied: false });
  expect(xp()).toBe(before);
  expect(roster().pilots[0].leadership).toBeUndefined();
});

async function preparePerson(patch: Partial<ICampaignRosterEntry>) {
  roster().applyPilotPatches(new Map([[pilotId, patch]]));
  await live().updateCampaign({
    options: {
      ...live().campaign!.options,
      useTradeSkills: true,
      useSupportEdge: true,
    },
  });
  expect(
    (await useCampaignPersistenceStore.getState().saveCampaign()).status,
  ).toBe('saved');
}

it('recovers the paid trade once, keeping the existing second job', async () => {
  await preparePerson({ secondaryRole: Role.DOCTOR });
  await interruptTraining('after charge', () =>
    learnTrade(pilotId, Role.VEHICLE_DRIVER),
  );
  const paid = xp();
  const [key, marker] = pendingPurchase();
  await reload();
  expect(savedPilot()).toMatchObject({
    secondaryRole: Role.DOCTOR,
    trades: [Role.VEHICLE_DRIVER],
    tradeSkills: { 'Gunnery/Vehicle': 8 },
  });
  localStorage.setItem(key, marker);
  await reload();
  expect(savedPilot().trades).toEqual([Role.VEHICLE_DRIVER]);
  expect(xp()).toBe(paid);
});

it('recovers a paid step of a later trade without changing its other skill', async () => {
  await preparePerson({
    trades: [Role.VEHICLE_DRIVER],
    tradeSkills: { 'Gunnery/Vehicle': 8, 'Piloting/Ground': 7 },
  });
  await interruptTraining('after charge', () =>
    trainTradeSkill(pilotId, 'Gunnery/Vehicle'),
  );
  const paid = xp();
  await reload();
  expect(savedPilot().tradeSkills).toEqual({
    'Gunnery/Vehicle': 7,
    'Piloting/Ground': 7,
  });
  expect(xp()).toBe(paid);
});

it('recovers paid Edge after a reload', async () => {
  await preparePerson({ secondaryRole: Role.DOCTOR });
  await interruptTraining('after charge', () => buyEdge(pilotId));
  const paid = xp();
  await reload();
  expect(savedPilot().edge).toBe(1);
  expect(xp()).toBe(paid);
});

/** Hold the first receipt after the server has checked it. */
function delayReceipt(purchaseId?: string) {
  const fetchMock = jest.mocked(global.fetch);
  const send = fetchMock.getMockImplementation()!;
  let release: (() => void) | undefined;
  fetchMock.mockImplementation(async (input, init) => {
    const response = await send(input, init);
    if (
      release ||
      !String(input).includes('/api/pilots/') ||
      (purchaseId && !String(init?.body).includes(purchaseId))
    )
      return response;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return response;
  });
  return async () => {
    expect(release).toBeDefined();
    release!();
    await settle();
  };
}

it('a late receipt does not write again after another window saved the grant', async () => {
  await interruptTraining('after charge');
  const paid = xp();
  const release = delayReceipt();
  const first = await reload();
  const second = openWindow();
  try {
    await second.open(id);
    await settle();
    expect(savedPilot().leadership).toBe(1);
    const puts = () =>
      jest
        .mocked(global.fetch)
        .mock.calls.filter(([, init]) => init?.method === 'PUT').length;
    const count = puts();
    await release();
    expect(puts()).toBe(count);
    expect(first.persistence.getState().saveState).not.toBe('conflict');
    expect(xp()).toBe(paid);
  } finally {
    second.close();
  }
});

it('a receipt that comes after switching campaigns stays with its original roster', async () => {
  await interruptTraining('after charge');
  const paid = xp();
  const release = delayReceipt();
  const next = await reload();
  const other = next.campaign
    .getState()
    .createCampaign('Elsewhere', 'mercenary');
  next.roster.getState().initRoster(other);
  next.roster.getState().addPilot(battleRosterEntry(pilotId));
  await release();
  expect(next.roster.getState().pilots[0].leadership).toBeUndefined();
  expect(savedPilot().leadership).toBeUndefined();
  await next.open(id);
  await settle();
  expect(savedPilot().leadership).toBe(1);
  expect(xp()).toBe(paid);
});

it('keeps the receipt when the check reaches the server before the payment', async () => {
  const before = xp();
  await interruptTraining('before charge');
  await reload();
  expect(xp()).toBe(before);
  const answer = await callPilotHandler(
    trainCommandSkill,
    'POST',
    { id: pilotId },
    payment,
  );
  expect(answer.ok).toBe(true);
  await reload();
  expect(savedPilot().leadership).toBe(1);
  expect(xp()).toBe(before - 30);
});

it('keeps the paid level if the page is lost while saving its roster', async () => {
  const fetchMock = jest.mocked(global.fetch);
  const send = fetchMock.getMockImplementation()!;
  let held = false;
  fetchMock.mockImplementation(async (input, init) => {
    if (!held && init?.method === 'PUT') {
      held = true;
      return never();
    }
    return send(input, init);
  });
  const before = xp();
  void train(pilotId, 'leadership');
  await settle();
  expect(held).toBe(true);
  expect(roster().pilots[0].leadership).toBe(1);
  expect(savedPilot().leadership).toBeUndefined();
  const next = await reload();
  expect(next.roster.getState().pilots[0].leadership).toBe(1);
  expect(savedPilot().leadership).toBe(1);
  expect(xp()).toBe(before - 30);
});

it('never follows an arbitrary pilot action or a receipt from another host', async () => {
  await interruptTraining('after charge');
  const [key, marker] = pendingPurchase();
  const paid = xp();
  const fetchMock = jest.mocked(global.fetch);
  for (const change of [
    { route: 'improve-gunnery' },
    { instanceId: 'another-host' },
  ]) {
    localStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(marker), ...change }),
    );
    fetchMock.mockClear();
    await reload();
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).includes('/api/pilots/'),
      ),
    ).toBe(false);
    expect(savedPilot().leadership).toBeUndefined();
    expect(xp()).toBe(paid);
  }
});

it('keeps the receipt when the earlier level has not been restored yet', async () => {
  roster().applyPilotPatches(new Map([[pilotId, { leadership: 1 }]]));
  await interruptTraining('after charge');
  const paid = xp();
  const [key] = pendingPurchase();
  localStorage.removeItem('campaign-store');
  const next = await reload();
  expect(next.roster.getState().pilots[0].leadership).toBeUndefined();
  expect(localStorage.getItem(key)).not.toBeNull();
  next.roster
    .getState()
    .applyPilotPatches(new Map([[pilotId, { leadership: 1 }]]));
  next.persistence.getState().markDirty();
  expect((await next.save()).status).toBe('saved');
  await reload();
  expect(savedPilot().leadership).toBe(2);
  expect(localStorage.getItem(key)).toBeNull();
  expect(xp()).toBe(paid);
});

it('checks the saved roster even if a clean browser copy already shows the paid level', async () => {
  await interruptTraining('after charge');
  const [key] = pendingPurchase();
  const paid = xp();
  // The roster and the campaign's dirty marker are two separate browser writes.
  roster().applyPilotPatches(new Map([[pilotId, { leadership: 1 }]]));
  const release = delayReceipt();
  const next = await reload();
  expect(next.roster.getState().pilots[0].leadership).toBe(1);
  expect(next.persistence.getState().dirty).toBe(false);
  expect(savedPilot().leadership).toBeUndefined();
  await release();
  expect(savedPilot().leadership).toBe(1);
  expect(localStorage.getItem(key)).toBeNull();
  expect(xp()).toBe(paid);
});

async function queueTrainingBehindSave() {
  const fetchMock = jest.mocked(global.fetch);
  const send = fetchMock.getMockImplementation()!;
  let release: (() => void) | undefined;
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).includes('/api/pilots/')) payment = String(init?.body);
    if (!release && init?.method === 'PUT') {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    return send(input, init);
  });
  const earlier = useCampaignPersistenceStore.getState().saveCampaign();
  await settle();
  expect(release).toBeDefined();
  const purchase = train(pilotId, 'leadership');
  await settle();
  expect(roster().pilots[0].leadership).toBe(1);
  const paid = xp();
  const [key] = pendingPurchase();
  return { earlier, release: release!, purchase, key, paid };
}

it('keeps the receipt when an earlier host refusal replaced the roster before the queued save', async () => {
  await live().updateCampaign({
    coopSession: createHostCoopSession('match-1', 'ROOM01'),
  });
  const { earlier, release, purchase, key, paid } =
    await queueTrainingBehindSave();
  const saved = rows.get(id)!;
  rows.set(id, {
    ...saved,
    version: saved.version + 1,
    body: { ...saved.body, name: 'Another window' },
  });
  release();
  expect((await earlier).status).toBe('conflict');
  await purchase;
  expect(rows.get(id)?.body.name).toBe('Another window');
  expect(savedPilot().leadership).toBeUndefined();
  expect(localStorage.getItem(key)).not.toBeNull();
  await reload();
  expect(savedPilot().leadership).toBe(1);
  expect(localStorage.getItem(key)).toBeNull();
  expect(xp()).toBe(paid);
});

it('keeps the receipt if a queued save uses a replacement roster in the same visit', async () => {
  const version = rows.get(id)!.version;
  const { earlier, release, purchase, key, paid } =
    await queueTrainingBehindSave();
  // A concurrent rollback replaced the roster, while the campaign stayed open.
  useCampaignRosterStore.setState({ pilots: [battleRosterEntry(pilotId)] });
  useCampaignPersistenceStore.getState().markDirty();
  release();
  expect((await earlier).status).toBe('saved');
  await purchase;
  expect(rows.get(id)!.version).toBe(version + 2);
  expect(savedPilot().leadership).toBeUndefined();
  expect(localStorage.getItem(key)).not.toBeNull();
  await reload();
  expect(savedPilot().leadership).toBe(1);
  expect(localStorage.getItem(key)).toBeNull();
  expect(xp()).toBe(paid);
});

it('ignores an old receipt after leaving and opening the same campaign again', async () => {
  await interruptTraining('after charge');
  const [key] = pendingPurchase();
  const paid = xp();
  const release = delayReceipt();
  const next = await reload();
  next.campaign.getState().createCampaign('Elsewhere', 'mercenary');
  const fetchMock = jest.mocked(global.fetch);
  const send = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (input, init) =>
    String(input).includes('/api/pilots/') ? never() : send(input, init),
  );
  await next.open(id);
  expect(next.roster.getState().campaignId).toBe(id);
  await release();
  expect(next.roster.getState().pilots[0].leadership).toBeUndefined();
  expect(savedPilot().leadership).toBeUndefined();
  expect(localStorage.getItem(key)).not.toBeNull();
  expect(xp()).toBe(paid);
});

it('restores two paid levels in one opening even when the second receipt arrives first', async () => {
  await interruptTraining('after charge');
  const [key] = pendingPurchase();
  const first = JSON.parse(payment);
  // A second window trained the next level before either roster save arrived.
  const second = keepTraining(pilotId, {
    route: 'train-command-skill',
    request: { skill: 'leadership', level: 1, campaign: first.campaign },
  });
  if (!second) throw new Error('Missing second purchase');
  const answer = await callPilotHandler(
    trainCommandSkill,
    'POST',
    { id: pilotId },
    JSON.stringify(paymentRequest(second)),
  );
  expect(answer.ok).toBe(true);
  const paid = xp();
  const release = delayReceipt(first.purchaseId);
  const next = await reload();
  expect(next.roster.getState().pilots[0].leadership).toBeUndefined();
  await release();
  expect(next.roster.getState().pilots[0].leadership).toBe(2);
  expect(savedPilot().leadership).toBe(2);
  expect(localStorage.getItem(key)).toBeNull();
  expect(xp()).toBe(paid);
});
