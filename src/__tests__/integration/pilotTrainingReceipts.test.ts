/** The real pilot journal with a versioned campaign server. A fresh window
 * inherits the browser storage, with no callbacks from the one that closed. */
import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import trainCommandSkill from '@/pages/api/pilots/[id]/train-command-skill';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import {
  callPilotHandler,
  createVaultPilot,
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
import { trainCommandSkill as train } from '@/stores/campaign/campaignPersonnelActions';
import { rehydrateStoredCampaign } from '@/stores/campaign/campaignStoreAccessor';
import {
  keepTraining,
  paymentRequest,
  grantTraining,
} from '@/stores/campaign/pendingPilotTraining';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const live = () => useCampaignStore().getState();
const persistence = () => useCampaignPersistenceStore.getState();
const roster = () => useCampaignRosterStore.getState();
const settle = () => jest.advanceTimersByTimeAsync(0);
const xp = () => serverPilot(pilotId)!.career!.xp;
const saved = () => rows.get(id)!.body;
const level = () => saved().rosterProjection!.pilots[0].leadership;

let id: string;
let pilotId: string;
let marker: string;
let checks: number;
let writes: number;
let release: () => void;
let close: (() => void) | undefined;

beforeEach(() => {
  jest.useFakeTimers();
  resetDayWorld();
  localStorage.clear();
  rows.clear();
  server.down = false;
  checks = writes = 0;
  getSQLiteService({ path: ':memory:' }).initialize();
  pilotId = createVaultPilot('Alice');
  getPilotRepository().addXp(pilotId, 100);
  usePilotStore.setState({
    pilots: [serverPilot(pilotId)!],
    vaultLoaded: true,
  });
  id = live().createCampaign('Before', 'mercenary');
  roster().initRoster(id);
  roster().addPilot(battleRosterEntry(pilotId));
  installCampaignPersistenceWiring();
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input) === `/api/pilots/${pilotId}/train-command-skill`) {
      const response = await callPilotHandler(
        trainCommandSkill,
        'POST',
        { id: pilotId },
        String(init?.body),
      );
      const request = JSON.parse(String(init?.body));
      if (request.receipt) {
        checks += 1;
        return response;
      }
      marker = Object.keys(localStorage).find((key) =>
        key.endsWith(request.purchaseId),
      )!;
      return new Promise<Response>((resolve) => {
        release = () => resolve(response);
      });
    }
    if (String(input).endsWith('/adopt')) {
      const { envelope } = JSON.parse(String(init?.body));
      return fakeServer(`/api/campaigns/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ envelope, baseVersion: 0 }),
      });
    }
    if (init?.method === 'PUT') writes += 1;
    return fakeServer(input, init);
  });
});

afterEach(() => {
  close?.();
  close = undefined;
  jest.clearAllTimers();
  jest.useRealTimers();
  resetDayWorld();
});

async function pay() {
  const before = xp();
  const result = train(pilotId, 'leadership');
  await settle();
  expect(xp()).toBe(before - 30);
  expect(localStorage.getItem(marker)).not.toBeNull();
  return { result, paid: xp() };
}

async function reopen() {
  uninstallCampaignPersistenceWiring();
  close?.();
  jest.clearAllTimers();
  const next = openWindow();
  close = next.close;
  await next.open(id);
  await settle();
  return next;
}

it.each(['first save', 'adoption', 'established'])(
  'recovers an unanswered payment at %s',
  async (stage) => {
    if (stage === 'adoption') {
      rehydrateStoredCampaign();
      await persistence().loadCampaign(id);
      expect(persistence().legacyUnadopted).toBe(true);
    }
    if (stage === 'established')
      expect((await persistence().saveCampaign()).status).toBe('saved');
    const { paid } = await pay();
    if (stage === 'first save')
      expect((await persistence().saveCampaign()).status).toBe('saved');
    if (stage === 'adoption')
      expect(await persistence().adoptLegacyCampaign()).toBe(true);
    expect(level()).toBeUndefined();
    await reopen();
    expect(checks).toBe(1);
    expect(level()).toBe(1);
    expect(xp()).toBe(paid);
    expect(localStorage.getItem(marker)).toBeNull();
  },
);

it.each(['first save', 'adoption'])(
  'recovers when both payment and %s answers are lost',
  async (stage) => {
    if (stage === 'adoption') {
      rehydrateStoredCampaign();
      await persistence().loadCampaign(id);
      expect(persistence().legacyUnadopted).toBe(true);
    }
    const { paid } = await pay();
    const send = jest.mocked(global.fetch).getMockImplementation()!;
    jest.mocked(global.fetch).mockImplementationOnce(async (input, init) => {
      await send(input, init);
      return new Promise<Response>(() => undefined);
    });
    if (stage === 'adoption') void persistence().adoptLegacyCampaign();
    else void persistence().saveCampaign();
    await settle();
    expect(level()).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(marker)!).instanceId).toBeNull();
    await reopen();
    expect(checks).toBe(1);
    expect(level()).toBe(1);
    expect(xp()).toBe(paid);
    expect(localStorage.getItem(marker)).toBeNull();
  },
);

it('retries an unassigned payment without taking a second price when the host marker write failed', async () => {
  const { paid } = await pay();
  const original = JSON.parse(localStorage.getItem(marker)!);
  const store = Storage.prototype.setItem;
  const full = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (key === marker) throw new DOMException('Full', 'QuotaExceededError');
      store.call(this, key, value);
    });
  expect((await persistence().saveCampaign()).status).toBe('saved');
  full.mockRestore();
  expect(JSON.parse(localStorage.getItem(marker)!).instanceId).toBeNull();
  const retry = keepTraining(pilotId, original)!;
  const response = await callPilotHandler(
    trainCommandSkill,
    'POST',
    { id: pilotId },
    JSON.stringify(paymentRequest(retry)),
  );
  expect(response.ok).toBe(true);
  expect(xp()).toBe(paid);
  expect(retry.purchaseId).toBe(original.purchaseId);
  await grantTraining(retry, persistence);
  expect(level()).toBe(1);
  expect(localStorage.getItem(marker)).toBeNull();
});

it('accepts the original answer when the first save finished during payment', async () => {
  const { result, paid } = await pay();
  expect((await persistence().saveCampaign()).status).toBe('saved');
  release();
  expect(await result).toMatchObject({ applied: true });
  expect(level()).toBe(1);
  expect(xp()).toBe(paid);
  expect(localStorage.getItem(marker)).toBeNull();
});

it.each(['different server', 'recreated campaign'])(
  'does not transfer an unanswered first purchase to a %s',
  async (change) => {
    const { paid } = await pay();
    if (change === 'recreated campaign') {
      live().createCampaign('Replacement', 'mercenary', undefined, {
        replacesId: id,
      });
      roster().initRoster(id);
      roster().addPilot(battleRosterEntry(pilotId));
    }
    expect((await persistence().saveCampaign()).status).toBe('saved');
    if (change === 'different server')
      rows.set(id, { ...rows.get(id)!, instanceId: 'host-b' });
    await reopen();
    expect(checks).toBe(0);
    expect(level()).toBeUndefined();
    expect(xp()).toBe(paid);
  },
);

async function reopenInterruptedHost() {
  expect((await persistence().saveCampaign()).status).toBe('saved');
  await live().updateCampaign({
    coopSession: createHostCoopSession('match-1', 'ROOM01'),
  });
  const { paid } = await pay();
  jest
    .mocked(global.fetch)
    .mockImplementationOnce(() => new Promise<Response>(() => undefined));
  void live().updateCampaign({ name: 'After' });
  await settle();
  const before = writes;
  const next = await reopen();
  return { paid, before, next };
}

it('leaves the host’s interrupted rename and paid training for Save Now', async () => {
  const { paid, before, next } = await reopenInterruptedHost();
  await jest.advanceTimersByTimeAsync(5000);
  expect(checks).toBe(1);
  expect(writes).toBe(before);
  expect(saved().name).toBe('Before');
  expect(level()).toBeUndefined();
  expect(next.campaign.getState().campaign?.name).toBe('After');
  expect(next.roster.getState().pilots[0].leadership).toBe(1);
  expect(next.persistence.getState().dirty).toBe(true);
  expect(localStorage.getItem(marker)).not.toBeNull();
  expect((await next.save()).status).toBe('saved');
  expect(writes).toBe(before + 1);
  expect(saved().name).toBe('After');
  expect(level()).toBe(1);
  expect(xp()).toBe(paid);
  expect(localStorage.getItem(marker)).toBeNull();
});

it.each(['reopen', 'late answer'])(
  'does not use a copied purchase journal from a previous server at first save (%s)',
  async (how) => {
    const previous = getOrCreateHostInstanceId();
    expect(previous).not.toBe('host-a');
    const { paid, result } = await pay();
    // A different server now has a copy of the pilot and the old journal.
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE campaign_host_instance SET instance_id = ? WHERE id = 1')
      .run('host-a');
    expect((await persistence().saveCampaign()).status).toBe('saved');
    if (how === 'reopen') await reopen();
    else {
      release();
      await result;
    }
    expect(level()).toBeUndefined();
    expect(xp()).toBe(paid);
    expect(localStorage.getItem(marker)).not.toBeNull();
  },
);

it('leaves a purchase already assigned by a different window on its own server', async () => {
  const { paid, result } = await pay();
  const other = JSON.stringify({
    ...JSON.parse(localStorage.getItem(marker)!),
    instanceId: 'host-b',
  });
  localStorage.setItem(marker, other);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  release();
  await result;
  await reopen();
  expect(checks).toBe(0);
  expect(localStorage.getItem(marker)).toBe(other);
  expect(level()).toBeUndefined();
  expect(xp()).toBe(paid);
});

it('retains verified training when the host save is refused', async () => {
  const { paid, next } = await reopenInterruptedHost();
  expect(next.roster.getState().pilots[0].leadership).toBe(1);
  jest.mocked(global.fetch).mockRejectedValueOnce(new TypeError('offline'));
  expect((await next.save()).status).toBe('error');
  expect(localStorage.getItem(marker)).not.toBeNull();
  expect(saved().name).toBe('Before');
  expect(level()).toBeUndefined();
  await reopen();
  expect(level()).toBe(1);
  expect(xp()).toBe(paid);
  expect(localStorage.getItem(marker)).toBeNull();
});
