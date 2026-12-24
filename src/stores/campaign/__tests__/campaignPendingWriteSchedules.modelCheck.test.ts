/**
 * Bounded exhaustive schedules of edits, saves, discard-time flushes,
 * read-backs and document reloads, run against the REAL persistence store.
 *
 * `campaignSaveState.modelCheck` explores the pure reducer alone. Here every
 * step runs the production effects as well: the marker sync subscription,
 * the `savedEditSeq` that `runSave` captures before its request, the keepalive
 * flush and its evidence, the read-back reconciliation, and the load-time
 * decision. The server is a compare-and-swap fake. A reload carries the
 * browser copy, its marker and its cache key through the browser codecs and
 * JSON, as storage would, into a new document.
 *
 * The expectations do not restate any of those rules. They are stated in terms
 * of the edit the player typed last, the edit the server row holds, and whether
 * the browser copy still carries a claim:
 *
 * - the browser copy always holds the player's latest edit;
 * - a copy the server does not hold always carries a claim for it;
 * - `saved` is never shown while the server holds something else;
 * - the server row never goes back to an older edit;
 * - no request leaves a document that holds a pending-write conflict;
 * - after a fault-free recovery the latest edit is on the server, or the
 *   document holds a pending-write conflict with the copy and claim intact.
 *
 * Schedules are enumerated shortest first, so the first failure reported is a
 * minimal counterexample.
 */

import type { StoreApi } from 'zustand';

import { createStore } from 'zustand/vanilla';

import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';
import type { IPendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { parsePendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';

import { isPendingWriteConflict } from '../campaignSaveState';
import { registerCampaignStoreAccessor } from '../campaignStoreAccessor';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
  __resetCampaignPersistenceCoordinationForTests,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  deserializeCampaign as readBrowserCopy,
  serializeCampaign as writeBrowserCopy,
} from '../useCampaignStore.persistence';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const HOST = 'instance-schedule-host';
const BASE_VERSION = 7;
const BASE_NAME = 'Server Base';
const SERVER_DEVICE = 'device-schedule-server';
const OTHER_DEVICE = 'other-campaign-writer';
const CAMPAIGN: ICampaign = { ...buildPopulatedCampaign(), name: BASE_NAME };
const START_TIME = new Date('2026-12-19T00:00:00.000Z');
/** A load runs migrations and roster restores between its awaits. */
const MICROTASK_ROUNDS = 40;
/** A timer, its write and one chained write, twice over, with room to spare. */
const RECOVERY_ROUNDS = 8;
const MAX_REPORTED_FAILURES = 5;
const EXPLORATION_TIMEOUT_MS = 180_000;

interface IMockCampaignStore {
  campaign: ICampaign | null;
  rehydratedCampaignId: string | null;
  cachedCampaignKey: ICampaignCacheKey | null;
  setCachedCampaignKey: (key: ICampaignCacheKey | null) => void;
  pendingWrite: IPendingWrite | null;
  setPendingWrite: (marker: IPendingWrite | null) => void;
  updateCampaign: (updates: Partial<ICampaign>) => void;
  switchCampaign: (campaign: ICampaign) => void;
}

type MockAccessor = Parameters<typeof registerCampaignStoreAccessor>[0];

/** How the fake server answers a GET: held for a later step, at once, or never. */
type ReadMode = 'defer' | 'answer' | 'fail';

type Outcome = 'saved' | 'held' | 'stuck';

interface IHttpReply {
  readonly status: number;
  readonly body: unknown;
}

interface IPendingPut {
  readonly baseVersion: number;
  readonly envelope: SerializedCampaign;
  readonly resolve: (response: Response) => void;
  readonly reject: (error: unknown) => void;
}

interface IPendingGet {
  readonly resolve: (response: Response) => void;
}

const persistence = () => useCampaignPersistenceStore.getState();

function reply(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

/** What crosses the wire or storage: JSON, never a shared object. */
function wire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** `Server Base` is edit 0; the player's edits are `edit-1`, `edit-2`, ... */
function editIndexOf(name: string): number {
  if (name === BASE_NAME) return 0;
  const match = /^edit-(\d+)$/.exec(name);
  if (match === null) throw new Error(`unexpected campaign name "${name}"`);
  return Number(match[1]);
}

async function settle(): Promise<void> {
  for (let round = 0; round < MICROTASK_ROUNDS; round += 1) {
    await Promise.resolve();
  }
}

/** The world the fetch spy and the conflict subscription report into. */
let active: ScheduleWorld | null = null;

class ScheduleWorld {
  serverVersion = BASE_VERSION;
  serverRow: SerializedCampaign;
  lastSent?: SerializedCampaign;
  readonly store: StoreApi<IMockCampaignStore>;
  /** Bumped by every reload; a request belongs to the document that sent it. */
  document = 0;
  edits = 0;
  reads = 0;
  puts: IPendingPut[] = [];
  gets: IPendingGet[] = [];
  loading: Promise<boolean> | null = null;
  readMode: ReadMode;
  keepaliveLands = false;
  conflictHeldInDocument: number | null = null;
  label = '';
  readonly violations: string[] = [];
  readonly faultFree: boolean;
  private readonly defaultReadMode: ReadMode;
  private readonly witness: Map<string, number>;

  constructor(
    defaultReadMode: ReadMode,
    faultFree: boolean,
    witness: Map<string, number>,
  ) {
    this.defaultReadMode = defaultReadMode;
    this.readMode = defaultReadMode;
    this.faultFree = faultFree;
    this.witness = witness;
    this.serverRow = {
      ...buildSerializedCampaign(CAMPAIGN, SERVER_DEVICE, BASE_VERSION),
      instanceId: HOST,
      authority: sourceCampaignAuthority(),
    };
    this.store = createStore<IMockCampaignStore>((set, get) => ({
      campaign: CAMPAIGN,
      rehydratedCampaignId: CAMPAIGN.id,
      cachedCampaignKey: { instanceId: HOST, revision: BASE_VERSION },
      setCachedCampaignKey: (key) => set({ cachedCampaignKey: key }),
      pendingWrite: null,
      setPendingWrite: (marker) => set({ pendingWrite: marker }),
      updateCampaign: (updates) => {
        const current = get().campaign;
        set({ campaign: current ? { ...current, ...updates } : null });
      },
      switchCampaign: (campaign) => set({ campaign }),
    }));
  }

  step(name: string): void {
    this.label = this.label === '' ? name : `${this.label} > ${name}`;
  }

  seen(name: string): void {
    this.witness.set(name, (this.witness.get(name) ?? 0) + 1);
  }

  violate(message: string): void {
    this.violations.push(`[${this.label || 'start'}] ${message}`);
  }

  latestName(): string {
    return this.edits === 0 ? BASE_NAME : `edit-${this.edits}`;
  }

  serverName(): string {
    return this.serverRow.body.name;
  }

  copyName(): string | undefined {
    return this.store.getState().campaign?.name;
  }

  claim(): IPendingWrite | null {
    return this.store.getState().pendingWrite;
  }

  /** The server's compare-and-swap, with the stored row it would answer. */
  arrive(baseVersion: number, envelope: SerializedCampaign): IHttpReply {
    if (baseVersion !== this.serverVersion) {
      return {
        status: 409,
        body: {
          kind: 'conflict',
          reason: 'base-state-unavailable',
          recoveryAction: 'resync-to-active-head',
          conflictingFields: [],
          currentVersion: this.serverVersion,
          current: wire(this.serverRow),
        },
      };
    }
    if (this.serverRow.originDeviceId === OTHER_DEVICE) {
      this.violate('overwrote another device without resolving the conflict');
    } else if (
      editIndexOf(envelope.body.name) < editIndexOf(this.serverName())
    ) {
      this.violate(
        `the server row went back from "${this.serverName()}" to "${envelope.body.name}"`,
      );
    }
    this.serverVersion = baseVersion + 1;
    this.serverRow = {
      ...wire(envelope),
      version: this.serverVersion,
      instanceId: HOST,
      authority: sourceCampaignAuthority(),
    };
    return { status: 200, body: wire(this.serverRow) };
  }

  fetch(init: RequestInit | undefined): Promise<Response> {
    const method = String(init?.method ?? 'GET').toUpperCase();
    if (method === 'GET') {
      this.reads += 1;
      if (this.readMode === 'answer') {
        return Promise.resolve(reply(200, wire(this.serverRow)));
      }
      if (this.readMode === 'fail') {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return new Promise<Response>((resolve) => {
        this.gets.push({ resolve });
      });
    }
    if (method !== 'PUT') {
      return Promise.reject(new Error(`unexpected ${method} request`));
    }
    const { envelope, baseVersion } = JSON.parse(String(init?.body)) as {
      envelope: SerializedCampaign;
      baseVersion: number;
    };
    const keepalive = init?.keepalive === true;
    this.lastSent = envelope;
    if (
      this.conflictHeldInDocument === this.document ||
      isPendingWriteConflict(persistence())
    ) {
      this.violate(
        `a ${keepalive ? 'keepalive' : 'ordinary'} PUT left a document holding a pending-write conflict`,
      );
    }
    if (keepalive) {
      if (!this.keepaliveLands) {
        this.seen('keepalive-lost');
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      const answer = this.arrive(baseVersion, envelope);
      this.seen(
        answer.status === 200 ? 'keepalive-landed' : 'keepalive-refused',
      );
      return Promise.resolve(reply(answer.status, answer.body));
    }
    return new Promise<Response>((resolve, reject) => {
      this.puts.push({ baseVersion, envelope, resolve, reject });
    });
  }

  edit(): void {
    if (this.gets.length > 0) this.seen('edit-before-first-read');
    if (persistence().baseVersion === 0) this.seen('edit-before-any-row');
    this.edits += 1;
    this.store.getState().updateCampaign({ name: `edit-${this.edits}` });
    persistence().markDirty();
  }

  async debounce(): Promise<void> {
    jest.advanceTimersByTime(AUTO_SAVE_DEBOUNCE_MS);
    await settle();
  }

  /**
   * The oldest ordinary write: answered, landed with its answer lost, or
   * never landed.
   */
  async deliverWrite(kind: 'ack' | 'late' | 'offline'): Promise<void> {
    const write = this.puts.shift();
    if (write === undefined) return;
    if (kind === 'offline') {
      this.seen('write-offline');
      write.reject(new TypeError('Failed to fetch'));
      await settle();
      return;
    }
    const answer = this.arrive(write.baseVersion, write.envelope);
    if (kind === 'late') {
      this.seen(
        answer.status === 200
          ? 'write-landed-answer-lost'
          : 'write-refused-answer-lost',
      );
      write.reject(new TypeError('Failed to fetch'));
      await settle();
      return;
    }
    if (answer.status === 200 && write.envelope.body.name !== this.copyName()) {
      this.seen('answer-behind-later-edit');
    }
    this.seen(answer.status === 200 ? 'write-acknowledged' : 'write-refused');
    write.resolve(reply(answer.status, answer.body));
    await settle();
  }

  async pagehide(lands: boolean): Promise<void> {
    this.keepaliveLands = lands;
    persistence().flushPendingMutations();
    await settle();
  }

  async pageshow(readable: boolean): Promise<void> {
    const baseBefore = persistence().baseVersion;
    const readsBefore = this.reads;
    this.readMode = readable ? 'answer' : 'fail';
    persistence().reconcileAfterDiscardFlush();
    await settle();
    this.readMode = this.defaultReadMode;
    if (persistence().baseVersion > baseBefore) {
      this.seen('flush-adopted-by-read-back');
    }
    if (!readable && this.reads > readsBefore) this.seen('read-back-failed');
  }

  /** What storage keeps for the next document: copy, claim and cache key. */
  private persistedCopy(): Partial<IMockCampaignStore> {
    const state = this.store.getState();
    return {
      campaign:
        state.campaign === null
          ? null
          : readBrowserCopy(
              wire(writeBrowserCopy(state.campaign)),
              new Map(),
              new Map(),
            ),
      pendingWrite: parsePendingWrite(wire(state.pendingWrite)),
      cachedCampaignKey: wire(state.cachedCampaignKey),
      rehydratedCampaignId: state.campaign?.id ?? null,
    };
  }

  /**
   * Discard the document. Requests that had not reached the server never
   * will, and no answer reaches anyone. The next document starts from what
   * storage kept and loads the campaign.
   */
  async reload(mode: ReadMode): Promise<void> {
    if (this.puts.length > 0) this.seen('reload-with-write-in-flight');
    if (this.gets.length > 0) this.seen('reload-before-read-answered');
    const kept = this.persistedCopy();
    this.puts = [];
    this.gets = [];
    this.loading = null;
    this.document += 1;
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    this.store.setState(kept);
    this.readMode = mode;
    const loading = persistence().loadCampaign(CAMPAIGN.id);
    if (mode === 'defer') {
      this.loading = loading;
      await settle();
      return;
    }
    const loaded = await loading;
    await settle();
    this.readMode = this.defaultReadMode;
    if (!loaded && mode === 'fail') this.seen('load-read-failed');
  }

  /** Answer the deferred read of the current document's load. */
  async answerRead(): Promise<void> {
    const read = this.gets.shift();
    if (read === undefined) return;
    this.seen(this.claim() === null ? 'read-without-claim' : 'read-with-claim');
    read.resolve(reply(200, wire(this.serverRow)));
    const loading = this.loading;
    this.loading = null;
    if (loading !== null) await loading;
    await settle();
  }

  /** Fault-free: fire armed timers and answer every write until quiet. */
  async settleSaves(): Promise<void> {
    for (let round = 0; round < RECOVERY_ROUNDS; round += 1) {
      if (this.puts.length > 0) {
        this.step('ack');
        await this.deliverWrite('ack');
      } else if (jest.getTimerCount() > 0) {
        this.step('debounce');
        await this.debounce();
      } else {
        return;
      }
      this.check();
    }
  }

  check(): void {
    const state = persistence();
    const copy = this.copyName();
    const claim = this.claim();
    if (copy !== this.latestName()) {
      this.violate(
        `the browser copy holds "${copy}" but the player last typed "${this.latestName()}"`,
      );
    }
    if (this.serverName() !== copy && claim?.campaignId !== CAMPAIGN.id) {
      this.violate(
        `the copy "${copy}" is not on the server ("${this.serverName()}") and carries no claim`,
      );
    }
    if (state.saveState === 'saved' && this.serverName() !== copy) {
      this.violate(
        `saved is shown while the server holds "${this.serverName()}" and the copy "${copy}"`,
      );
    }
    if (
      this.faultFree &&
      (state.saveState === 'conflict' || state.saveState === 'error')
    ) {
      this.violate(`${state.saveState} although no fault was injected`);
    }
  }

  outcome(): Outcome {
    const state = persistence();
    const claim = this.claim();
    if (this.puts.length > 0 || this.gets.length > 0) {
      this.violate('requests still in flight after recovery');
      return 'stuck';
    }
    if (
      state.saveState === 'saved' &&
      !state.dirty &&
      claim === null &&
      this.serverName() === this.latestName()
    ) {
      return 'saved';
    }
    if (
      !this.faultFree &&
      isPendingWriteConflict(state) &&
      state.dirty &&
      this.copyName() === this.latestName() &&
      claim?.campaignId === CAMPAIGN.id
    ) {
      return 'held';
    }
    this.violate(
      `recovery ended ${state.saveState} (dirty=${state.dirty}, claim=${claim !== null}) with the server at "${this.serverName()}" and the latest edit "${this.latestName()}"`,
    );
    return 'stuck';
  }
}

interface IFamily<S extends string> {
  /** Steps every schedule starts with. */
  readonly prefix: readonly S[];
  readonly alphabet: readonly S[];
  /** Every schedule of length 0..depth after the prefix is run. */
  readonly depth: number;
  readonly readMode: ReadMode;
  /** No fault is injected: a conflict or an error is itself a failure. */
  readonly faultFree: boolean;
  readonly perform: (world: ScheduleWorld, step: S) => Promise<void>;
  /** Fault-free recovery after the schedule. */
  readonly recover: (world: ScheduleWorld) => Promise<void>;
}

/**
 * Fault-free: every write is answered and every read lands, but in any order
 * against edits, timers and reloads, and a reload may come before the read.
 */
type AcknowledgedStep = 'edit' | 'debounce' | 'put-ack' | 'reload' | 'read';

const ACKNOWLEDGED: IFamily<AcknowledgedStep> = {
  prefix: [],
  alphabet: ['edit', 'debounce', 'put-ack', 'reload', 'read'],
  depth: 4,
  readMode: 'defer',
  faultFree: true,
  perform: async (world, step) => {
    switch (step) {
      case 'edit':
        world.edit();
        return;
      case 'debounce':
        return world.debounce();
      case 'put-ack':
        return world.deliverWrite('ack');
      case 'reload':
        return world.reload('defer');
      case 'read':
        return world.answerRead();
    }
  },
  // Reopen and edit before the first read lands, then let everything finish.
  recover: async (world) => {
    world.step('recover: reload');
    await world.reload('defer');
    world.check();
    world.step('edit');
    world.edit();
    world.check();
    world.step('read');
    await world.answerRead();
    world.check();
    await world.settleSaves();
  },
};

/**
 * Faults: answers lost after a write landed, writes that never land,
 * keepalive flushes that land or are dropped, read-backs and loads that fail.
 */
type FaultStep =
  | 'edit'
  | 'debounce'
  | 'put-ack'
  | 'put-late'
  | 'put-offline'
  | 'pagehide-lands'
  | 'pagehide-lost'
  | 'pageshow-read'
  | 'pageshow-unread'
  | 'reload-read'
  | 'reload-unread';

const FAULTS: IFamily<FaultStep> = {
  prefix: ['edit'],
  alphabet: [
    'edit',
    'debounce',
    'put-ack',
    'put-late',
    'put-offline',
    'pagehide-lands',
    'pagehide-lost',
    'pageshow-read',
    'pageshow-unread',
    'reload-read',
    'reload-unread',
  ],
  depth: 3,
  readMode: 'answer',
  faultFree: false,
  perform: async (world, step) => {
    switch (step) {
      case 'edit':
        world.edit();
        return;
      case 'debounce':
        return world.debounce();
      case 'put-ack':
        return world.deliverWrite('ack');
      case 'put-late':
        return world.deliverWrite('late');
      case 'put-offline':
        return world.deliverWrite('offline');
      case 'pagehide-lands':
        return world.pagehide(true);
      case 'pagehide-lost':
        return world.pagehide(false);
      case 'pageshow-read':
        return world.pageshow(true);
      case 'pageshow-unread':
        return world.pageshow(false);
      case 'reload-read':
        return world.reload('answer');
      case 'reload-unread':
        return world.reload('fail');
    }
  },
  recover: async (world) => {
    world.step('recover: reload');
    await world.reload('answer');
    world.check();
    await world.settleSaves();
  },
};

function* schedulesOfLength<S>(
  alphabet: readonly S[],
  length: number,
  prefix: readonly S[] = [],
): Generator<readonly S[]> {
  if (length === 0) {
    yield prefix;
    return;
  }
  for (const step of alphabet) {
    yield* schedulesOfLength(alphabet, length - 1, [...prefix, step]);
  }
}

function* schedulesUpTo<S>(
  alphabet: readonly S[],
  depth: number,
): Generator<readonly S[]> {
  for (let length = 0; length <= depth; length += 1) {
    yield* schedulesOfLength(alphabet, length);
  }
}

async function startRun<S extends string>(
  family: IFamily<S>,
  witness: Map<string, number>,
): Promise<ScheduleWorld> {
  jest.clearAllTimers();
  jest.setSystemTime(START_TIME);
  const world = new ScheduleWorld(family.readMode, family.faultFree, witness);
  active = world;
  registerCampaignStoreAccessor(
    () => world.store as unknown as ReturnType<MockAccessor>,
  );
  useCampaignPersistenceStore.getState().reset();
  __resetCampaignPersistenceCoordinationForTests();
  useCampaignRosterStore.getState().reset();
  // A clean copy of the row the server holds, as a completed load leaves it.
  useCampaignPersistenceStore.setState({
    campaignId: CAMPAIGN.id,
    baseVersion: BASE_VERSION,
  });
  await settle();
  return world;
}

async function runSchedule<S extends string>(
  family: IFamily<S>,
  schedule: readonly S[],
  witness: Map<string, number>,
): Promise<{ readonly outcome: Outcome; readonly violations: string[] }> {
  const world = await startRun(family, witness);
  for (const step of [...family.prefix, ...schedule]) {
    world.step(step);
    await family.perform(world, step);
    world.check();
  }
  await family.recover(world);
  const outcome = world.outcome();
  return { outcome, violations: world.violations };
}

interface IExploration {
  readonly runs: number;
  readonly outcomes: Record<Outcome, number>;
  readonly witness: ReadonlyMap<string, number>;
  readonly failures: readonly string[];
}

async function explore<S extends string>(
  family: IFamily<S>,
): Promise<IExploration> {
  const witness = new Map<string, number>();
  const outcomes: Record<Outcome, number> = { saved: 0, held: 0, stuck: 0 };
  const failures: string[] = [];
  let runs = 0;
  for (const schedule of schedulesUpTo(family.alphabet, family.depth)) {
    runs += 1;
    const { outcome, violations } = await runSchedule(
      family,
      schedule,
      witness,
    );
    outcomes[outcome] += 1;
    if (violations.length > 0 && failures.length < MAX_REPORTED_FAILURES) {
      failures.push(violations[0]);
    }
  }
  return { runs, outcomes, witness, failures };
}

function unseen(
  witness: ReadonlyMap<string, number>,
  names: readonly string[],
): string[] {
  return names.filter((name) => (witness.get(name) ?? 0) === 0);
}

describe('pending-write schedules over the real persistence store', () => {
  let unsubscribe: () => void = () => undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation((_input: RequestInfo | URL, init?: RequestInit) =>
        active === null
          ? Promise.reject(new Error('no schedule is running'))
          : active.fetch(init),
      );
    unsubscribe = useCampaignPersistenceStore.subscribe((state) => {
      if (active !== null && isPendingWriteConflict(state)) {
        active.conflictHeldInDocument = active.document;
      }
    });
  });

  afterEach(() => {
    unsubscribe();
    active = null;
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignRosterStore.getState().reset();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  // The rows each mutant in the verification report is expected to fail on,
  // kept as named replays so a failure points at one schedule.
  describe('named schedules', () => {
    it.each([
      { stage: 'flush', sameBody: true, laterEdit: false },
      { stage: 'flush', sameBody: true, laterEdit: true },
      { stage: 'flush', sameBody: false, laterEdit: true },
      { stage: 'retry', sameBody: true, laterEdit: false },
      { stage: 'retry', sameBody: false, laterEdit: true },
    ])(
      'keeps a second writer’s row and the local edit ($stage, same body $sameBody, later edit $laterEdit)',
      async ({ stage, sameBody, laterEdit }) => {
        const world = await startRun(FAULTS, new Map());
        world.edit();
        await world.pagehide(false);
        if (stage === 'retry') {
          // Read our old base, then lose the race while the retry is in flight.
          await world.reload('answer');
          await world.debounce();
          expect(world.puts).toHaveLength(1);
        }
        const sent = world.lastSent;
        if (!sent) throw new Error('The client never sent the pending edit');
        world.serverVersion += 1;
        const other = {
          ...wire(sent),
          version: world.serverVersion,
          instanceId: HOST,
          authority: sourceCampaignAuthority(),
          originDeviceId: OTHER_DEVICE,
          body: sameBody
            ? wire(sent.body)
            : { ...wire(sent.body), name: 'Written elsewhere' },
        };
        world.serverRow = wire(other);
        if (laterEdit) world.edit();
        if (stage === 'flush') await world.pageshow(true);
        else await world.deliverWrite('ack');
        world.check();
        await FAULTS.recover(world);
        expect(world.violations).toEqual([]);
        expect(world.serverRow).toEqual(wire(other));
        // A refused save whose very content the row already holds is saved.
        const alreadyThere = stage === 'retry' && sameBody && !laterEdit;
        expect(world.outcome()).toBe(alreadyThere ? 'saved' : 'held');
        expect(world.claim()?.baseVersion).toBe(
          alreadyThere ? undefined : BASE_VERSION,
        );
      },
    );

    it.each<{ readonly schedule: readonly AcknowledgedStep[] }>([
      // The recovery's edit before the first read, on an unclaimed copy.
      { schedule: [] },
      // A clean acknowledgement, then the recovery's pre-read edit.
      { schedule: ['edit', 'debounce', 'put-ack'] },
      // An acknowledgement that arrives after a later edit.
      { schedule: ['edit', 'debounce', 'edit', 'put-ack'] },
      // A reload while the write is in flight; the write never lands.
      { schedule: ['edit', 'debounce', 'reload', 'read'] },
    ])(
      'acknowledged: $schedule ends saved with no violation',
      async ({ schedule }) => {
        const result = await runSchedule(ACKNOWLEDGED, schedule, new Map());

        expect(result.violations).toEqual([]);
        expect(result.outcome).toBe('saved');
      },
    );

    it.each<{
      readonly schedule: readonly FaultStep[];
      readonly expected: Outcome;
    }>([
      // A flush landed, an edit followed, and the read-back proved the flush.
      {
        schedule: ['pagehide-lands', 'edit', 'pageshow-read'],
        expected: 'saved',
      },
      // The write landed but its answer was lost: the marker proves it is ours.
      { schedule: ['debounce', 'put-late'], expected: 'saved' },
      // A flush raced the in-flight save and landed first.
      {
        schedule: ['debounce', 'pagehide-lands', 'put-ack'],
        expected: 'saved',
      },
      // The write landed, its answer was lost and its retry never answered:
      // the landed one is not the last write of its kind.
      { schedule: ['debounce', 'put-late', 'debounce'], expected: 'saved' },
      {
        schedule: ['pagehide-lands', 'edit', 'pagehide-lands'],
        expected: 'saved',
      },
      {
        schedule: ['pagehide-lands', 'edit', 'pagehide-lost'],
        expected: 'saved',
      },
    ])(
      'faults: $schedule ends $expected with no violation',
      async ({ schedule, expected }) => {
        const result = await runSchedule(FAULTS, schedule, new Map());

        expect(result.violations).toEqual([]);
        expect(result.outcome).toBe(expected);
      },
    );
  });

  // No reload: the refusal itself has to recognise our own row.
  it.each([false, true])(
    'saves on when a write is refused by our own unanswered one (edit between %s)',
    async (edited) => {
      const world = await startRun(FAULTS, new Map());
      world.edit();
      await world.debounce();
      await world.deliverWrite('late');
      if (edited) world.edit();
      await world.debounce();
      await world.deliverWrite('ack');
      world.check();
      expect(persistence().saveState).not.toBe('conflict');
      await world.settleSaves();

      expect(world.violations).toEqual([]);
      expect(world.outcome()).toBe('saved');
      // Without an edit the row already holds it all: nothing to write again.
      expect(world.serverVersion).toBe(BASE_VERSION + (edited ? 2 : 1));
    },
  );

  it(
    'every fault-free schedule of up to 4 steps ends saved, never conflicted, with no edit unclaimed',
    async () => {
      const result = await explore(ACKNOWLEDGED);

      expect(result.failures).toEqual([]);
      // 5 steps, every length 0..4: 1 + 5 + 25 + 125 + 625.
      expect(result.runs).toBe(781);
      expect(result.outcomes).toEqual({ saved: 781, held: 0, stuck: 0 });
      expect(
        unseen(result.witness, [
          'answer-behind-later-edit',
          'edit-before-first-read',
          'reload-with-write-in-flight',
          'reload-before-read-answered',
          'read-with-claim',
          'read-without-claim',
          'write-acknowledged',
        ]),
      ).toEqual([]);
      expect(result.witness.get('write-refused') ?? 0).toBe(0);
    },
    EXPLORATION_TIMEOUT_MS,
  );

  it(
    'every schedule of up to 3 faults after an edit keeps the edit claimed and recovers it or holds it',
    async () => {
      const result = await explore(FAULTS);

      expect(result.failures).toEqual([]);
      // 11 steps, every length 0..3: 1 + 11 + 121 + 1331.
      expect(result.runs).toBe(1464);
      expect(result.outcomes).toEqual({ saved: 1464, held: 0, stuck: 0 });
      expect(
        unseen(result.witness, [
          'answer-behind-later-edit',
          'write-acknowledged',
          'write-refused',
          'write-landed-answer-lost',
          'write-offline',
          'keepalive-landed',
          'keepalive-refused',
          'keepalive-lost',
          'flush-adopted-by-read-back',
          'read-back-failed',
          'load-read-failed',
          'edit-before-any-row',
          'reload-with-write-in-flight',
        ]),
      ).toEqual([]);
    },
    EXPLORATION_TIMEOUT_MS,
  );
});
