/**
 * One campaign browser, two windows: each window is its own module registry
 * (its own stores), both share the jsdom localStorage and one fake server
 * that refuses a PUT whose baseVersion is not the row's version.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  countCopies,
  leaveOldCopy,
  oldSalvage,
} from './unreadCampaignCopies.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// Every window loads the app again, for stores of its own. These three modules
// hold no campaign state and took a third of that time, so windows share them.
const mockShared: Record<string, unknown> = {};
jest.mock('zod', () => (mockShared.zod ??= jest.requireActual<object>('zod')));
jest.mock(
  '@/utils/construction/equipmentBVCatalogData',
  () =>
    (mockShared.catalog ??= jest.requireActual<object>(
      '@/utils/construction/equipmentBVCatalogData',
    )),
);
jest.mock(
  '@/utils/construction/equipmentBV/nativeWeaponFlags',
  () =>
    (mockShared.flags ??= jest.requireActual<object>(
      '@/utils/construction/equipmentBV/nativeWeaponFlags',
    )),
);

/** The windows' BroadcastChannel: heard by every other open channel. */
const channels = new Set<FakeChannel>();
class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() {
    channels.add(this);
  }
  postMessage(data: unknown): void {
    channels.forEach((other) => {
      if (other !== this) other.onmessage?.({ data });
    });
  }
}

const rows = new Map<string, SerializedCampaign>();
let serverDown = false;

function reply(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(JSON.stringify(body)),
  } as Response;
}

async function fakeServer(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if (serverDown) throw new TypeError('Failed to fetch');
  const id = decodeURIComponent(String(input).split('/api/campaigns/')[1]);
  const row = rows.get(id);
  if (init?.method !== 'PUT') {
    return row ? reply(200, row) : reply(404, {});
  }
  const { envelope, baseVersion } = JSON.parse(String(init.body)) as {
    envelope: SerializedCampaign;
    baseVersion: number;
  };
  const version = row?.version ?? 0;
  if (baseVersion !== version) {
    return reply(409, {
      kind: 'conflict',
      reason: 'base-state-unavailable',
      recoveryAction: 'resync-to-active-head',
      conflictingFields: [],
      currentVersion: version,
      current: row,
    });
  }
  const stored: SerializedCampaign = {
    ...envelope,
    version: baseVersion + 1,
    instanceId: 'host-a',
    authority: sourceCampaignAuthority(),
  };
  rows.set(id, stored);
  return reply(200, stored);
}

type StoreModule = typeof import('../useCampaignStore');
type PersistenceModule = typeof import('../useCampaignPersistenceStore');
type RosterModule = typeof import('../useCampaignRosterStore');
type WiringModule = typeof import('../campaignPersistenceWiring');
type ForceModule = typeof import('../campaignForceActions');
type SessionModule = typeof import('../coopSessionActions');

/** A fresh document: new stores, hydrated from whatever storage holds now. */
function openWindow() {
  let toast!: jest.Mock;
  let modules!: [
    StoreModule,
    PersistenceModule,
    RosterModule,
    WiringModule,
    ForceModule,
    SessionModule,
  ];
  jest.isolateModules(() => {
    ({ toast } = jest.requireMock('@/components/shared/Toast'));
    modules = [
      jest.requireActual('../useCampaignStore'),
      jest.requireActual('../useCampaignPersistenceStore'),
      jest.requireActual('../useCampaignRosterStore'),
      jest.requireActual('../campaignPersistenceWiring'),
      jest.requireActual('../campaignForceActions'),
      jest.requireActual('../coopSessionActions'),
    ];
  });
  const [store, persistence, roster, wiring, forces, session] = modules;
  const campaign = store.useCampaignStore();
  const save = persistence.useCampaignPersistenceStore;
  wiring.installCampaignPersistenceWiring();
  return {
    campaign,
    persistence: save,
    roster: roster.useCampaignRosterStore,
    forces,
    session,
    toast,
    async open(id: string) {
      await save.getState().loadCampaign(id);
    },
    rename(name: string) {
      void campaign.getState().updateCampaign({ name });
    },
    save: () => save.getState().saveCampaign(),
  };
}

async function newCampaign(name: string): Promise<string> {
  const w = openWindow();
  const id = w.campaign.getState().createCampaign(name, 'davion') as string;
  w.roster.getState().initRoster(id);
  await w.save();
  expect(rows.get(id)?.version).toBe(1);
  return id;
}

const pilot = (name: string) =>
  ({
    pilotId: `pilot-${name}`,
    pilotName: name,
    status: 'active',
    primaryRole: 'Pilot',
    rankIndex: 0,
    xp: 0,
  }) as never;

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  serverDown = false;
  channels.clear();
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Window A renames while the server is unreachable, then is closed. */
async function editThatNeverLeft(a: ReturnType<typeof openWindow>) {
  serverDown = true;
  a.rename('Typed while the server was down');
  await a.save();
  expect(a.persistence.getState().saveState).toBe('error');
  serverDown = false;
}

it('keeps an unsaved edit when another window opens another campaign', async () => {
  const y = await newCampaign('Y');
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  await editThatNeverLeft(a);

  await openWindow().open(y);

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.campaign.getState().campaign?.name).toBe(
    'Typed while the server was down',
  );
});

it('shows a conflict for an unsaved edit that another window wrote over', async () => {
  const x = await newCampaign('X');
  const b = openWindow();
  await b.open(x);
  const a = openWindow();
  await a.open(x);
  await editThatNeverLeft(a);

  void b.campaign.getState().updateCampaign({ description: 'from B' });
  await b.save();

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.persistence.getState().saveState).toBe('conflict');
});

it('keeps a waiting battle result when another window saves', async () => {
  const x = await newCampaign('X');
  const b = openWindow();
  await b.open(x);
  const a = openWindow();
  await a.open(x);
  serverDown = true;
  const log = Array.from({ length: 20 }, (_, sequence) => ({ sequence }));
  a.campaign.getState().enqueueOutcome({
    matchId: 'match-1',
    contractId: null,
    scenarioId: null,
    report: { log },
    unitDeltas: [],
  } as unknown as ICombatOutcome);
  await a.save();
  serverDown = false;

  void b.campaign.getState().updateCampaign({ description: 'from B' });
  await b.save();

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.campaign.getState().pendingBattleOutcomes).toEqual([
    expect.objectContaining({ matchId: 'match-1', report: { log } }),
  ]);
});

it('does not bring back a roster change the server refused', async () => {
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  const b = openWindow();
  await b.open(x);

  a.roster.getState().addPilot(pilot('Alice'));
  a.persistence.getState().markDirty();
  await a.save();
  b.roster.getState().addPilot(pilot('Bob'));
  b.persistence.getState().markDirty();
  await b.save();
  expect(b.persistence.getState().saveState).toBe('conflict');
  a.rename('A carries on');
  await a.save();
  expect(rows.get(x)?.version).toBe(3);

  const reopened = openWindow();
  await reopened.open(x);
  reopened.rename('One more edit');
  await reopened.save();
  expect(
    rows.get(x)?.body.rosterProjection?.pilots.map((p) => p.pilotId),
  ).toEqual(['pilot-Alice']);
});

it('does not bring back a force dropped by "Use Server Version"', async () => {
  const x = await newCampaign('X');
  const y = await newCampaign('Y');
  const a = openWindow();
  await a.open(x);
  const b = openWindow();
  // Window B came to X from another campaign, so it holds a forces store.
  await b.open(y);
  await b.open(x);
  a.rename('A saved first');
  await a.save();

  expect(b.campaign.getState().forcesStore).not.toBeNull();
  await b.forces.addForce('Bravo, to be discarded');
  await b.save();
  expect(b.persistence.getState().saveState).toBe('conflict');
  await b.persistence.getState().resolveConflictTakeServer();

  // Mission launch calls the campaign store's saveCampaign.
  await b.campaign.getState().saveCampaign();
  await b.save();
  expect(
    Array.from(
      b.campaign.getState().campaign?.forces.values() ?? [],
      (force) => force.name,
    ),
  ).not.toContain('Bravo, to be discarded');
});

it('keeps an unsaved edit when the same window opens another campaign', async () => {
  const y = await newCampaign('Y');
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  await editThatNeverLeft(a);

  await a.open(y);
  expect(a.campaign.getState().campaign?.name).toBe('Y');
  await a.open(x);

  expect(a.campaign.getState().campaign?.name).toBe(
    'Typed while the server was down',
  );
  await a.save();
  expect(rows.get(x)?.body.name).toBe('Typed while the server was down');
  expect(localStorage.getItem(`unsaved-campaign-${x}`)).toBeNull();
});

it('keeps the hire of an unsaved roster, and saves it once reopened', async () => {
  const y = await newCampaign('Y');
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  serverDown = true;
  a.roster.getState().addPilot(pilot('Alice'));
  a.persistence.getState().markDirty();
  await a.save();
  serverDown = false;
  await openWindow().open(y);

  const reopened = openWindow();
  await reopened.open(x);
  await reopened.save();
  expect(
    rows.get(x)?.body.rosterProjection?.pilots.map((p) => p.pilotId),
  ).toEqual(['pilot-Alice']);
});

it('does not bother another window with edits already refused in this one', async () => {
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  const b = openWindow();
  await b.open(x);
  a.rename('From A');
  await a.save();
  b.rename('From B');
  await b.save();
  expect(b.persistence.getState().saveState).toBe('conflict');
  a.rename('A carries on');
  await a.save();

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.persistence.getState().saveState).toBe('saved');
  expect(reopened.campaign.getState().campaign?.name).toBe('A carries on');
});

describe('copies older versions left, with two windows', () => {
  type Window = ReturnType<typeof openWindow>;
  const held = (w: Window) => countCopies(w.campaign.getState().campaign!);
  const oldCopy = (id: string) => localStorage.getItem(`campaign-${id}`);

  /** The row and both windows hold a campaign an older version saved. */
  async function twoWindows() {
    const x = await newCampaign('X');
    const row = rows.get(x)!;
    rows.set(x, { ...row, body: { ...row.body, ...oldSalvage(['old-1']) } });
    localStorage.clear();
    const a = openWindow();
    await a.open(x);
    const b = openWindow();
    await b.open(x);
    leaveOldCopy(a.campaign.getState().campaign!);
    expect([held(a), held(b)]).toEqual([2, 2]);
    return { x, a, b };
  }

  it("keeps them while another window's edit is unsaved", async () => {
    const { x, a, b } = await twoWindows();
    await editThatNeverLeft(b);
    await a.save();
    expect(held(a)).toBe(2);
    expect(oldCopy(x)).not.toBeNull();
  });

  it('keeps them while an unsaved copy is put aside', async () => {
    const { x, a, b } = await twoWindows();
    await editThatNeverLeft(b);
    a.rename('From A');
    await a.save();
    expect(localStorage.getItem(`unsaved-campaign-${x}`)).not.toBeNull();
    expect(held(a)).toBe(2);
    expect(oldCopy(x)).not.toBeNull();
  });

  it('drops them in both at once and stays without a conflict', async () => {
    const { x, a, b } = await twoWindows();
    await Promise.all([a.save(), b.save()]);
    expect(oldCopy(x)).toBeNull();
    for (const [index, w] of [a, b, a].entries()) {
      await w.open(x);
      w.rename(`Change ${index}`);
      await w.save();
      expect(w.persistence.getState().saveState).toBe('saved');
      expect(held(w)).toBe(0);
      expect(rows.get(x)!.body.name).toBe(`Change ${index}`);
    }
  });

  it('asks nothing when a window that still has them makes the same change', async () => {
    const { x, a, b } = await twoWindows();
    await a.save();
    await b.open(x);
    expect([held(a), held(b)]).toEqual([0, 2]);
    a.rename('Same name');
    b.rename('Same name');
    await a.save();
    await b.save();
    expect(b.persistence.getState().saveState).toBe('saved');
  });

  it('drops the copy an older version in another window writes again', async () => {
    const { x, a } = await twoWindows();
    await a.save();
    expect(oldCopy(x)).toBeNull();
    leaveOldCopy(a.campaign.getState().campaign!);
    await a.save();
    expect(oldCopy(x)).toBeNull();
  });

  it("drops them on a host's page after its own save", async () => {
    const { x, a } = await twoWindows();
    void a.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('ABC234', 'match-1'),
    });
    await a.save();
    expect(held(a)).toBe(0);
    expect(oldCopy(x)).toBeNull();
    expect(a.persistence.getState()).toMatchObject({
      dirty: false,
      saveState: 'saved',
    });
  });
});

describe('saves announced between windows', () => {
  const settle = () => jest.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    Object.assign(globalThis, { BroadcastChannel: FakeChannel });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'BroadcastChannel');
  });

  async function twoWindows() {
    const x = await newCampaign('X');
    channels.clear();
    const a = openWindow();
    await a.open(x);
    const b = openWindow();
    await b.open(x);
    return { x, a, b };
  }

  it('shows a save of one window in the other, which can then save too', async () => {
    const { x, a, b } = await twoWindows();
    a.rename('From A');
    a.roster.getState().addPilot(pilot('Alice'));
    await a.save();
    await settle();

    expect(b.campaign.getState().campaign?.name).toBe('From A');
    expect(b.roster.getState().pilots.map((p) => p.pilotId)).toEqual([
      'pilot-Alice',
    ]);
    expect(b.persistence.getState().dirty).toBe(false);

    void b.campaign.getState().updateCampaign({ description: 'From B' });
    await b.save();
    await settle();
    expect(rows.get(x)?.version).toBe(3);
    expect(a.campaign.getState().campaign?.description).toBe('From B');
    expect(a.campaign.getState().campaign?.name).toBe('From A');
  });

  it('reads the save once its own day is done, without a warning', async () => {
    const { a, b } = await twoWindows();
    b.toast.mockClear();
    b.campaign.setState({ dayAdvanceInFlight: true });
    a.rename('From A');
    await a.save();
    await settle();
    expect(b.campaign.getState().campaign?.name).toBe('X');

    b.campaign.setState({ dayAdvanceInFlight: false });
    await settle();
    expect(b.campaign.getState().campaign?.name).toBe('From A');
    expect(b.toast).not.toHaveBeenCalled();
  });

  it('asks nothing when both windows made the very same change', async () => {
    const { x, a, b } = await twoWindows();
    a.rename('Same name');
    await jest.advanceTimersByTimeAsync(5);
    b.rename('Same name');
    await a.save();
    await settle();

    expect(b.persistence.getState()).toMatchObject({
      saveState: 'saved',
      dirty: false,
      baseVersion: 2,
    });
    expect(b.toast).not.toHaveBeenCalled();
    void b.campaign.getState().updateCampaign({ description: 'From B' });
    await b.save();
    expect(rows.get(x)).toMatchObject({
      version: 3,
      body: { name: 'Same name', description: 'From B' },
    });
  });

  it('ends a session in both windows without a question', async () => {
    const { x, a, b } = await twoWindows();
    const session = createHostCoopSession('ABC234', 'match-ended');
    void a.campaign.getState().updateCampaign({ coopSession: session });
    await a.save();
    await settle();
    expect(b.campaign.getState().campaign?.coopSession).toEqual(session);

    // B has not heard of a change A saves together with the session's end.
    channels.clear();
    void a.campaign.getState().updateCampaign({ description: 'From A' });
    await a.save();
    await a.session.leaveEndedCoopSession('match-ended');
    await b.session.leaveEndedCoopSession('match-ended');
    await settle();

    expect(b.persistence.getState().saveState).toBe('saved');
    expect(b.campaign.getState().campaign?.description).toBe('From A');
    expect(rows.get(x)?.body.coopSession).toBeUndefined();
  });

  it('ends the session in a version that still holds it', async () => {
    const { x, a, b } = await twoWindows();
    void a.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('ABC234', 'match-ended'),
    });
    await a.save();
    await settle();
    channels.clear();
    void a.campaign.getState().updateCampaign({ description: 'From A' });
    await a.save();
    await b.session.leaveEndedCoopSession('match-ended');

    expect(b.persistence.getState().saveState).toBe('saved');
    expect(rows.get(x)?.body.description).toBe('From A');
    expect(rows.get(x)?.body.coopSession).toBeUndefined();
  });

  it("says nothing while a host's own change is still being answered", async () => {
    const { a, b } = await twoWindows();
    void a.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('ABC234', 'match-live'),
    });
    await a.save();
    await settle();
    b.toast.mockClear();
    // A committed change shows here before the window has read the saved row.
    b.persistence.getState().markDirty();
    await a.save();
    await settle();
    expect(b.toast).not.toHaveBeenCalled();

    await b.persistence.getState().refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: b.campaign.getState().campaign?.id as string },
    });
    await settle();
    expect(b.persistence.getState()).toMatchObject({
      dirty: false,
      saveState: 'saved',
      baseVersion: a.persistence.getState().baseVersion,
    });
    expect(b.toast).not.toHaveBeenCalled();
  });

  it('leaves a window with unsaved edits alone and tells it', async () => {
    const { a, b } = await twoWindows();
    b.rename('Typed in B');
    a.rename('From A');
    await a.save();
    await settle();

    expect(b.campaign.getState().campaign?.name).toBe('Typed in B');
    expect(b.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('changed in another window'),
      }),
    );
  });

  it('tells a window whose own save cannot reach the server', async () => {
    const { a, b } = await twoWindows();
    b.rename('Typed in B');
    a.rename('From A');
    // Only B is cut off.
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation((input, init) =>
        String(init?.body).includes('Typed in B')
          ? Promise.reject(new TypeError('Failed to fetch'))
          : fakeServer(input, init),
      );
    await a.save();
    await settle();

    expect(b.campaign.getState().campaign?.name).toBe('Typed in B');
    expect(b.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('changed in another window'),
      }),
    );
  });

  it('keeps an edit made while the other save is being read', async () => {
    const { a, b } = await twoWindows();
    a.rename('From A');
    const saved = a.save();
    // The answer to B's read is held back until B has typed.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await saved;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      await held;
      return fakeServer(input, init);
    });
    channels.forEach((channel) =>
      channel.onmessage?.({
        data: { campaignId: b.campaign.getState().campaign?.id, version: 9 },
      }),
    );
    await settle();
    b.rename('Typed in B');
    release();
    await settle();
    expect(b.campaign.getState().campaign?.name).toBe('Typed in B');
  });
});
