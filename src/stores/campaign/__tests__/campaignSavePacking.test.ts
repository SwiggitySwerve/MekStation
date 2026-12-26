/**
 * Packing a save takes a moment between reading the campaign and sending it.
 * Whatever happens in that moment, the server gets the saves it got when they
 * were sent at once: the same ones, in the same order, none twice.
 *
 * jsdom has no streams, so the packing here is a promise the test settles;
 * `campaignSaveRequest.test.ts` runs the real one.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import { registerCampaignStoreAccessor } from '../campaignStoreAccessor';
import {
  __resetCampaignPersistenceCoordinationForTests,
  AUTO_SAVE_DEBOUNCE_MS,
  KEEPALIVE_FLUSH_BODY_CAP_BYTES,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

interface MockCampaignStore {
  campaign: ICampaign;
  switchCampaign: (campaign: ICampaign) => void;
}

/** A packed body: its text, so a test can read what was sent. */
class PackedBody {
  constructor(readonly text: string) {}
}

interface Sent {
  readonly form: 'packed' | 'plain' | 'keepalive';
  readonly baseVersion: number;
  readonly name: string;
}

const STREAM_GLOBALS = ['CompressionStream', 'Blob', 'Response'] as const;
const persistence = () => useCampaignPersistenceStore.getState();
const settle = () => jest.advanceTimersByTimeAsync(0);

describe('a campaign save that is being packed', () => {
  let live: StoreApi<MockCampaignStore>;
  let sent: Sent[];
  let version: number;
  let finishPacking: Array<() => void>;
  const originals = STREAM_GLOBALS.map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );

  /** Give this window the streams a browser has, or take them away. */
  function setCanPack(canPack: boolean): void {
    if (!canPack) {
      Reflect.deleteProperty(globalThis, 'CompressionStream');
      return;
    }
    const fakes = {
      CompressionStream: class {},
      Blob: class {
        constructor(readonly parts: readonly string[]) {}
        stream = () => ({ pipeThrough: () => this.parts.join('') });
      },
      Response: class {
        constructor(readonly text: string) {}
        arrayBuffer = () =>
          new Promise((resolve) => {
            finishPacking.push(() => resolve(new PackedBody(this.text)));
          });
      },
    };
    for (const name of STREAM_GLOBALS)
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value: fakes[name],
      });
  }

  const edit = (name: string, description = ''): void =>
    live.setState({
      campaign: { ...live.getState().campaign, name, description },
    });

  beforeEach(() => {
    jest.useFakeTimers();
    sent = [];
    version = 0;
    finishPacking = [];
    live = createStore<MockCampaignStore>((set) => ({
      campaign: buildPopulatedCampaign(),
      switchCampaign: (campaign) => set({ campaign }),
    }));
    registerCampaignStoreAccessor(
      (() => live) as unknown as Parameters<
        typeof registerCampaignStoreAccessor
      >[0],
    );
    useCampaignRosterStore.setState({ campaignId: null });
    __resetCampaignPersistenceCoordinationForTests();
    persistence().reset();
    persistence().initializeCreatedCampaign(live.getState().campaign.id);
    // The server's compare-and-swap: a save at the stored version is taken.
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const packed = init?.body as unknown;
      const text = packed instanceof PackedBody ? packed.text : String(packed);
      const { envelope, baseVersion } = JSON.parse(text) as {
        envelope: SerializedCampaign;
        baseVersion: number;
      };
      sent.push({
        form: init?.keepalive
          ? 'keepalive'
          : packed instanceof PackedBody
            ? 'packed'
            : 'plain',
        baseVersion,
        name: envelope.body.name,
      });
      const taken = baseVersion === version;
      if (taken) version += 1;
      return {
        ok: taken,
        status: taken ? 200 : 409,
        json: async () => ({ ...envelope, version }),
      } as Response;
    });
    installCampaignPersistenceWiring();
    setCanPack(true);
  });

  afterEach(() => {
    uninstallCampaignPersistenceWiring();
    persistence().reset();
    for (const [name, original] of originals)
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('keeps two saves in order, the second at the version of the first', async () => {
    edit('first');
    const first = persistence().saveCampaign();
    await settle();
    edit('second');
    const second = persistence().saveCampaign();
    await settle();
    expect(finishPacking).toHaveLength(1);
    expect(sent).toEqual([]);

    finishPacking[0]!();
    await first;
    await settle();
    finishPacking[1]!();
    await second;
    expect(sent).toEqual([
      { form: 'packed', baseVersion: 0, name: 'first' },
      { form: 'packed', baseVersion: 1, name: 'second' },
    ]);
    expect(persistence()).toMatchObject({ dirty: false, baseVersion: 2 });
  });

  it('still owes an edit made while the save before it was packed', async () => {
    edit('first');
    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    edit('second');
    finishPacking[0]!();
    await settle();
    expect(persistence()).toMatchObject({ dirty: true, baseVersion: 1 });

    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    finishPacking[1]!();
    await settle();
    expect(sent.map(({ name }) => name)).toEqual(['first', 'second']);
    expect(persistence()).toMatchObject({ dirty: false, baseVersion: 2 });
  });

  /** Closes the page while the save of `edit` is packed; what was sent then. */
  const closeWhilePacking = async (description = ''): Promise<Sent[]> => {
    edit('saved', description);
    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    expect(sent).toEqual([]);
    edit('edited while packing', description);
    window.dispatchEvent(new Event('pagehide'));
    const inTheEvent = [...sent];
    finishPacking[0]!();
    await settle();
    expect(sent).toEqual(inTheEvent);
    return inTheEvent;
  };

  it('sends one save on a page close, the newest, which outlives the page', async () => {
    expect(await closeWhilePacking()).toEqual([
      { form: 'keepalive', baseVersion: 0, name: 'edited while packing' },
    ]);
  });

  it('sends the save it was packing plain when the page-close save is too large', async () => {
    expect(
      await closeWhilePacking('x'.repeat(KEEPALIVE_FLUSH_BODY_CAP_BYTES)),
    ).toEqual([{ form: 'plain', baseVersion: 0, name: 'saved' }]);
  });

  it('sends the save of a campaign the page has left on its own', async () => {
    edit('left');
    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    const { campaign } = live.getState();
    live.setState({ campaign: { ...campaign, id: 'next', name: 'next' } });
    persistence().initializeCreatedCampaign('next');
    persistence().markDirty();
    window.dispatchEvent(new Event('pagehide'));
    expect(sent.map(({ form, name }) => [form, name])).toEqual([
      ['keepalive', 'next'],
      ['plain', 'left'],
    ]);
  });

  it('takes the answer of that save in a page that stays open', async () => {
    edit('saved');
    const saving = persistence().saveCampaign();
    await settle();
    window.dispatchEvent(new Event('pagehide'));
    await saving;
    expect(sent.map(({ form }) => form)).toEqual(['keepalive']);
    expect(persistence()).toMatchObject({
      dirty: false,
      baseVersion: 1,
      saveState: 'saved',
    });
  });

  describe('without a whole answer the server may have stored it', () => {
    const answers = {
      lost: async () => Promise.reject(new TypeError('Failed to fetch')),
      cut: async () =>
        ({
          ok: true,
          status: 200,
          json: async (): Promise<unknown> =>
            Promise.reject(new TypeError('network error')),
        }) as Response,
      // An older server cannot unpack a save, and has stored nothing.
      'too old': async () =>
        ({ ok: false, status: 400, json: async () => null }) as Response,
    };
    const unanswered = { status: 'error', temporary: 'unanswered' };

    it.each([
      ['packed', ['lost'], unanswered],
      ['packed', ['cut'], unanswered],
      ['page-close', ['lost'], unanswered],
      ['page-close', ['cut'], unanswered],
      ['packed', ['too old', 'lost'], unanswered],
      ['packed', ['too old', 'cut'], unanswered],
      ['packed', ['too old'], { status: 'saved' }],
    ] as const)('%s save, answers %j', async (form, given, expected) => {
      const fetchMock = jest.mocked(globalThis.fetch);
      for (const answer of given)
        fetchMock.mockImplementationOnce(answers[answer]);
      edit('saved');
      const saving = persistence().saveCampaign();
      await settle();
      if (form === 'packed') finishPacking[0]!();
      else window.dispatchEvent(new Event('pagehide'));

      expect(await saving).toMatchObject(expected);
      expect(fetchMock.mock.calls[0]?.[1]?.keepalive ?? false).toBe(
        form === 'page-close',
      );
      expect(persistence().dirty).toBe(expected.status === 'error');
    });
  });
});
