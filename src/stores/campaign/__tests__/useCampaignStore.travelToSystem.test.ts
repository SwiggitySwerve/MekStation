import { createDefaultStanding } from '@/lib/campaign/factionStanding/standingService';
import { loadStarMap } from '@/lib/starmap/starMap';
import {
  disableDiagnosticCapture,
  enableDiagnosticCapture,
  getCapturedDiagnostics,
} from '@/utils/logger';

import { arrivalNewsOf } from '../campaignJourney';
import { createCampaignStore } from '../useCampaignStore';

beforeAll(loadStarMap);

describe('what the arrival says of a world that changed hands', () => {
  // The store saves to the browser; the next store would read it back.
  afterEach(() => localStorage.clear());

  /** A company on Terra on `date` that has travelled to `systemId`. */
  async function arrived(date: string, systemId: string) {
    const store = createCampaignStore();
    store.getState().createCampaign('Test Campaign', 'davion');
    store.setState({
      campaign: {
        ...store.getState().campaign!,
        currentDate: new Date(`${date}T00:00:00.000Z`),
      },
    });
    expect(await store.getState().travelToSystem(systemId, true)).toBe(true);
    const { activityLog, campaign } = store.getState();
    return { activityLog, campaign: campaign! };
  }

  it('says it in one line, on the day of arrival only', async () => {
    const { activityLog, campaign } = await arrived('3040-01-18', 'galatea');
    expect(arrivalNewsOf(activityLog, campaign)).toBe(
      'While you travelled, Galatea passed from the Lyran Commonwealth to the Federated Commonwealth Alliance.',
    );
    const nextDay = {
      ...campaign,
      currentDate: new Date(campaign.currentDate.getTime() + 86_400_000),
    };
    expect(arrivalNewsOf(activityLog, nextDay)).toBeUndefined();
    expect(
      arrivalNewsOf(activityLog, { ...campaign, currentSystemId: 'terra' }),
    ).toBeUndefined();
  });

  it('says nothing where the owner is the same', async () => {
    const { activityLog, campaign } = await arrived('3025-01-18', 'galatea');
    expect(arrivalNewsOf(activityLog, campaign)).toBeUndefined();
  });

  it('says nothing for a journey logged without it', async () => {
    const { activityLog, campaign } = await arrived('3040-01-18', 'galatea');
    const older = activityLog.map((entry) =>
      entry.category === 'travel'
        ? { ...entry, payload: { ...entry.payload, ownerNews: undefined } }
        : entry,
    );
    expect(arrivalNewsOf(older, campaign)).toBeUndefined();
  });
});

describe('useCampaignStore.travelToSystem', () => {
  beforeEach(() => {
    enableDiagnosticCapture();
  });

  afterEach(() => {
    disableDiagnosticCapture(true);
  });

  function freshStoreWithCampaign(): ReturnType<typeof createCampaignStore> {
    const store = createCampaignStore();
    store.getState().createCampaign('Test Campaign', 'davion');
    return store;
  }

  it('returns false when no campaign is loaded', () => {
    const store = createCampaignStore();
    expect(store.getState().travelToSystem('luthien')).toBe(false);
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_invalid_action_rejected',
          metadata: expect.objectContaining({
            domain: 'starmap',
            commandId: 'starmap.travel.luthien',
            reasonCodes: expect.arrayContaining(['campaign-missing']),
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });

  it('returns false on unknown systemId without mutating state', () => {
    const store = freshStoreWithCampaign();
    const beforeLog = store.getState().activityLog.length;
    const beforeCurrent = store.getState().campaign?.currentSystemId;
    const result = store.getState().travelToSystem('not-a-real-system');
    expect(result).toBe(false);
    expect(store.getState().campaign?.currentSystemId).toBe(beforeCurrent);
    expect(store.getState().activityLog.length).toBe(beforeLog);
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_preview_rejected',
          metadata: expect.objectContaining({
            domain: 'starmap',
            commandId: 'starmap.travel.not-a-real-system',
            reasonCodes: expect.arrayContaining(['destination-unknown']),
            userVisibleStateChanged: false,
          }),
        }),
        expect.objectContaining({
          event: 'command_invalid_action_rejected',
          metadata: expect.objectContaining({
            reasonCodes: expect.arrayContaining(['destination-unknown']),
          }),
        }),
      ]),
    );
  });

  it('refuses a system whose faction outlawed the company', () => {
    const store = freshStoreWithCampaign();
    const campaign = store.getState().campaign!;
    store.setState({
      campaign: {
        ...campaign,
        factionStandings: {
          Kurita: { ...createDefaultStanding('Kurita'), regard: -50 },
        },
      },
    });
    const before = store.getState().campaign;

    expect(store.getState().travelToSystem('luthien')).toBe(false);
    expect(store.getState().campaign).toBe(before);
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_invalid_action_rejected',
          metadata: expect.objectContaining({
            reasonCodes: expect.arrayContaining(['system-closed']),
          }),
        }),
      ]),
    );
  });

  it('returns false on empty systemId', () => {
    const store = freshStoreWithCampaign();
    expect(store.getState().travelToSystem('')).toBe(false);
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_malformed_payload_rejected',
          metadata: expect.objectContaining({
            payloadKind: 'destination-system-id',
            reasonCodes: ['destination-empty'],
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });

  it('previews travel without mutating state', () => {
    const store = freshStoreWithCampaign();
    const before = store.getState().campaign;

    const preview = store.getState().previewTravelToSystem('luthien');

    expect(preview?.status).toBe('ready');
    expect(preview?.destinationSystem?.id).toBe('luthien');
    expect(store.getState().campaign?.currentSystemId).toBe(
      before?.currentSystemId,
    );
    expect(store.getState().activityLog).toHaveLength(0);
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_preview_created',
          metadata: expect.objectContaining({
            domain: 'starmap',
            commandId: 'starmap.travel.luthien',
            reasonCodes: ['travel-route-ready'],
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });

  it('commits the approved preview and emits travel plus finance log entries', () => {
    const store = freshStoreWithCampaign();
    const beforeLog = store.getState().activityLog.length;
    const preview = store.getState().previewTravelToSystem('luthien');

    const result = store.getState().travelToSystem('luthien');

    expect(result).toBe(true);
    expect(store.getState().campaign?.currentSystemId).toBe('luthien');
    expect(store.getState().campaign?.currentDate.toISOString()).toBe(
      preview?.arrivalDate,
    );
    const log = store.getState().activityLog;
    expect(log.length).toBe(beforeLog + 2);
    expect(log.some((entry) => entry.category === 'finances')).toBe(true);
    const travel = log.find((entry) => entry.category === 'travel');
    expect(travel).toBeDefined();
    if (travel?.category === 'travel') {
      expect(travel.payload.event).toBe('jump');
      expect(travel.payload.toSystemId).toBe('luthien');
      expect(travel.payload.toSystemName).toBe('Luthien');
      expect(travel.payload.fromSystemId).toBe('terra');
    }
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_commit_succeeded',
          entityIds: expect.objectContaining({
            commandId: 'starmap.travel.luthien',
          }),
          metadata: expect.objectContaining({
            domain: 'starmap',
            userVisibleStateChanged: true,
            persistenceRef: expect.stringContaining('campaign:campaign-'),
            resultingStateSummary: 'Test Campaign arrived at Luthien',
          }),
        }),
      ]),
    );
  });

  it.each([
    { pay: false, paid: false },
    { pay: true, paid: true },
    { pay: undefined, paid: true },
  ])('commits a journey by payForTransport $pay', ({ pay, paid }) => {
    const store = freshStoreWithCampaign();
    const campaign = store.getState().campaign!;
    store.setState({
      campaign: {
        ...campaign,
        options: { ...campaign.options, payForTransport: pay },
      },
    });

    // The activity log outlives a test, so only this journey's entries count.
    const logged = store.getState().activityLog.length;

    expect(store.getState().travelToSystem('luthien')).toBe(true);

    const { finances } = store.getState().campaign!;
    expect(
      finances.transactions.some(({ id }) => id.startsWith('tx-travel-')),
    ).toBe(paid);
    expect(
      store
        .getState()
        .activityLog.slice(logged)
        .some(({ id }) => id.startsWith('act-finances-travel-fee')),
    ).toBe(paid);
    const committed = getCapturedDiagnostics().find(
      ({ event }) => event === 'command_commit_succeeded',
    );
    expect(JSON.stringify(committed).includes('tx-travel-')).toBe(paid);
  });

  it('files every entry of a jump under the campaign that jumped', () => {
    const store = freshStoreWithCampaign();
    const { id } = store.getState().campaign!;

    expect(store.getState().travelToSystem('luthien')).toBe(true);

    // The log may hold other campaigns' entries; a jump's ids name its own.
    const written = store
      .getState()
      .activityLog.filter((entry) => entry.id.includes(id));
    expect(
      written.map((entry) => [entry.category, entry.campaignId]).sort(),
    ).toEqual([
      ['finances', id],
      ['travel', id],
    ]);
  });

  it('treats undefined currentSystemId as Terra (legacy no-op)', () => {
    const store = freshStoreWithCampaign();
    expect(store.getState().campaign?.currentSystemId).toBeUndefined();
    const result = store.getState().travelToSystem('terra');
    expect(result).toBe(false);
  });

  it('no-ops when destination equals current system', () => {
    const store = freshStoreWithCampaign();
    expect(store.getState().travelToSystem('luthien')).toBe(true);
    const beforeLog = store.getState().activityLog.length;
    const result = store.getState().travelToSystem('luthien');
    expect(result).toBe(false);
    expect(store.getState().activityLog.length).toBe(beforeLog);
  });

  it('emits fromSystemId reflecting the previous location across two jumps', () => {
    const store = freshStoreWithCampaign();
    store.getState().travelToSystem('luthien');
    store.getState().travelToSystem('sian');
    const travelEntries = store
      .getState()
      .activityLog.filter((entry) => entry.category === 'travel');
    const last = travelEntries[travelEntries.length - 1];
    if (last?.category === 'travel') {
      expect(last.payload.fromSystemId).toBe('luthien');
      expect(last.payload.toSystemId).toBe('sian');
    } else {
      throw new Error('Last travel entry should be a travel entry');
    }
  });
});
