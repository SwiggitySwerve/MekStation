/**
 * Exhaustive bounded interleavings of customizer edits, undo, redo, branching
 * edits, one outstanding library save (success or failure) and draft reload,
 * driven through the production code rather than a model of it: the registry
 * store (createAndRegisterUnit, hydrateOrCreateUnit), its wrapped edit actions
 * and edit history (getUnitEditHistory), and the library save owner
 * (saveUnitToLibrary) with a deferred library API. Each transition replays its
 * trace on a fresh store and compares the result with an independent abstract
 * oracle.
 *
 * unitSaveState.modelCheck.test.ts proves the pure save-state owner's rules;
 * unitEditHistory.test.ts and unitLibrarySave.test.ts pin single scenarios.
 * This file covers their combinations: undo and redo while a save is
 * outstanding, completion after newer edits, branching after a completed
 * save, failure with and without a receipt, and reload before and after one.
 *
 * Finite boundary: two years (edits toggle between them), two designations
 * (the original and the one the save applies), at most two undo entries, at
 * most two save requests, one request in flight at a time (the
 * single-in-flight requirement), a single library writer, and page reload
 * only while no request is in flight. Separate schedules replace a tab while
 * its save can still complete in the same document, and characterize a
 * create whose server write landed before its reply was lost. Library
 * `PUT /api/units/custom/:id` currently performs no compare-and-swap version
 * check (last-writer-wins across concurrent tabs or devices), which lies
 * outside this single-writer proof. The oracle state fixes every observation,
 * so states are deduplicated by it; hidden store state that two traces could
 * reach differently is outside the proof. The 50-entry cap, compound
 * transactions and storage failures are covered in unitEditHistory.test.ts.
 *
 * @spec openspec/specs/customizer-edit-recovery/spec.md
 */
import type { TabInfo } from '@/stores/useTabManagerStore';

import {
  LIBRARY_SAVE_FAILED_MESSAGE,
  saveUnitToLibrary,
  type LibrarySaveOutcome,
} from '@/components/customizer/tabs/unitLibrarySave';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import {
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from '@/stores/unit/unitEditSnapshot';
import { LIBRARY_WRITER_VERSION } from '@/stores/unitSaveState';
import { getEditorSaveState } from '@/stores/unitSaveStateAdapters';
import { createDefaultUnitState, type UnitStore } from '@/stores/unitState';
import {
  clearAllStores,
  createAndRegisterUnit,
  getUnitStore,
  hydrateOrCreateUnit,
  unregisterStore,
} from '@/stores/unitStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { create: jest.fn(), save: jest.fn() },
}));
jest.mock('@/utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Oracle: an abstract editor written from the spec, independent of production.
// ---------------------------------------------------------------------------

type YearIndex = 0 | 1;
type Action =
  | 'edit'
  | 'undo'
  | 'redo'
  | 'save'
  | 'save-succeeds'
  | 'save-fails'
  | 'reload';
type Start = 'clean' | 'unknown-baseline';

interface IContent {
  readonly year: YearIndex;
  /** Whether the draft carries the designation the save applies. */
  readonly saved: boolean;
}

interface IEdit {
  readonly from: YearIndex;
  readonly to: YearIndex;
}

interface IOracle extends IContent {
  readonly past: readonly IEdit[];
  readonly future: readonly IEdit[];
  /** The editor's clean baseline; null when unknown. A receipt supersedes it. */
  readonly baseline: IContent | null;
  /** Submitted year of the last confirmed save; its designation is the saved one. */
  readonly receipt: {
    readonly year: YearIndex;
    readonly version: number;
  } | null;
  /** Content shown when the outstanding request was submitted. */
  readonly pending: (IContent & { readonly version: number }) | null;
  readonly requests: number;
}

const MAX_UNDO_ENTRIES = 2;
const MAX_REQUESTS = 2;
const ACTIONS: readonly Action[] = [
  'edit',
  'undo',
  'redo',
  'save',
  'save-succeeds',
  'save-fails',
  'reload',
];

const ORIGINAL: IContent = { year: 0, saved: false };
const START: Record<Start, IOracle> = {
  clean: {
    ...ORIGINAL,
    past: [],
    future: [],
    baseline: ORIGINAL,
    receipt: null,
    pending: null,
    requests: 0,
  },
  'unknown-baseline': {
    ...ORIGINAL,
    past: [],
    future: [],
    baseline: null,
    receipt: null,
    pending: null,
    requests: 0,
  },
};

const sameContent = (a: IContent, b: IContent) =>
  a.year === b.year && a.saved === b.saved;
const contentKey = (c: IContent) =>
  `year-${c.year}/${c.saved ? 'saved' : 'original'}`;
const receiptContent = (o: IOracle): IContent | null =>
  o.receipt && { year: o.receipt.year, saved: true };
const baselineOf = (o: IOracle) => receiptContent(o) ?? o.baseline;
const modifiedOf = (o: IOracle) => {
  const baseline = baselineOf(o);
  return baseline === null || !sameContent(o, baseline);
};
const oracleKey = (o: IOracle) =>
  JSON.stringify([
    o.year,
    o.saved,
    o.past,
    o.future,
    o.receipt ? null : o.baseline,
    o.receipt,
    o.pending,
    o.requests,
  ]);

function enabledActions(o: IOracle): readonly Action[] {
  return ACTIONS.filter((action) => {
    switch (action) {
      case 'edit':
        return o.past.length < MAX_UNDO_ENTRIES;
      case 'undo':
        return o.past.length > 0;
      case 'redo':
        return o.future.length > 0;
      case 'save':
        return o.pending === null && o.requests < MAX_REQUESTS;
      case 'save-succeeds':
      case 'save-fails':
        return o.pending !== null;
      case 'reload':
        return o.pending === null;
    }
  });
}

type ExpectedOutcome =
  | { readonly kind: 'saved'; readonly version: number }
  | { readonly kind: 'saved-with-newer-edits'; readonly version: number }
  | { readonly kind: 'failed' };

interface IOracleStep {
  readonly next: IOracle;
  readonly outcome?: ExpectedOutcome;
  readonly request?: 'create' | 'overwrite';
}

function stepOracle(o: IOracle, action: Action): IOracleStep {
  switch (action) {
    case 'edit': {
      const edit: IEdit = { from: o.year, to: o.year === 0 ? 1 : 0 };
      return {
        next: { ...o, year: edit.to, past: [...o.past, edit], future: [] },
      };
    }
    case 'undo': {
      const edit = o.past[o.past.length - 1];
      return {
        next: {
          ...o,
          year: edit.from,
          past: o.past.slice(0, -1),
          future: [...o.future, edit],
        },
      };
    }
    case 'redo': {
      const edit = o.future[o.future.length - 1];
      return {
        next: {
          ...o,
          year: edit.to,
          past: [...o.past, edit],
          future: o.future.slice(0, -1),
        },
      };
    }
    case 'save':
      return {
        next: {
          ...o,
          requests: o.requests + 1,
          pending: { year: o.year, saved: o.saved, version: o.requests + 1 },
        },
        request: o.receipt ? 'overwrite' : 'create',
      };
    case 'save-succeeds': {
      const pending = o.pending!;
      // The designation applies only when the draft is still what was submitted.
      const saved = sameContent(o, pending) ? true : o.saved;
      const next: IOracle = {
        ...o,
        saved,
        receipt: { year: pending.year, version: pending.version },
        pending: null,
      };
      return {
        next,
        outcome: {
          kind: modifiedOf(next) ? 'saved-with-newer-edits' : 'saved',
          version: pending.version,
        },
      };
    }
    case 'save-fails':
      return { next: { ...o, pending: null }, outcome: { kind: 'failed' } };
    case 'reload':
      // Session history resets; without a receipt, only a clean draft keeps
      // a known baseline.
      return {
        next: {
          ...o,
          past: [],
          future: [],
          baseline: o.receipt
            ? o.baseline
            : modifiedOf(o)
              ? null
              : { year: o.year, saved: o.saved },
        },
      };
  }
}

/** Behaviours the bounded run must reach for the proof to say anything. */
function coverageTags(from: IOracle, action: Action, to: IOracle): string[] {
  const tags: string[] = [];
  const during = from.pending !== null;
  if (action === 'edit' && from.future.length > 0)
    tags.push('branch-clears-redo');
  if (action === 'edit' && !modifiedOf(to))
    tags.push('edit-back-to-baseline-is-clean');
  if (
    action === 'edit' &&
    baselineOf(from) === null &&
    sameContent(to, ORIGINAL)
  )
    tags.push('unknown-baseline-stays-modified');
  if (during && action === 'edit') tags.push('edit-during-save');
  if (during && action === 'undo') tags.push('undo-during-save');
  if (during && action === 'redo') tags.push('redo-during-save');
  if (action === 'save' && from.receipt) tags.push('overwrite-request');
  if (action === 'save-succeeds')
    tags.push(
      sameContent(from, from.pending!)
        ? 'save-succeeds-for-current-draft'
        : 'save-succeeds-after-newer-edits',
    );
  if (action === 'save-succeeds' && from.receipt)
    tags.push('save-replaces-receipt');
  if (
    (action === 'undo' || action === 'redo') &&
    from.receipt &&
    modifiedOf(from) &&
    !modifiedOf(to)
  )
    tags.push('history-returns-to-receipt-clean');
  if (
    (action === 'undo' || action === 'redo') &&
    from.receipt &&
    !modifiedOf(from) &&
    modifiedOf(to)
  )
    tags.push('history-leaves-receipt-modified');
  if (action === 'save-fails' && from.receipt)
    tags.push('failure-keeps-receipt');
  if (action === 'save-fails' && !from.receipt)
    tags.push('failure-invents-no-receipt');
  if (action === 'reload' && from.receipt) tags.push('reload-keeps-receipt');
  if (action === 'reload' && !from.receipt && modifiedOf(from))
    tags.push('reload-loses-dirty-baseline');
  if (action === 'reload' && from.past.length + from.future.length > 0)
    tags.push('reload-clears-history');
  return tags;
}

// ---------------------------------------------------------------------------
// Driver: the production store, history and library save owner.
// ---------------------------------------------------------------------------

const UNIT_ID = '77777777-7777-4777-8777-777777777777';
const LIBRARY_ID = 'custom-model-check';
const OPTIONS = {
  id: UNIT_ID,
  name: 'Model Check',
  tonnage: 50,
  techBase: TechBase.INNER_SPHERE,
};
const SAVED_DESIGNATION = {
  chassis: 'Saved Chassis',
  model: 'SV-1',
  name: 'Saved Chassis SV-1',
};
const DRAFT_KEY = `megamek-unit-${UNIT_ID}`;
const DEFAULT_STATE = createDefaultUnitState(OPTIONS);
const ORIGINAL_DESIGNATION = {
  chassis: DEFAULT_STATE.chassis,
  model: DEFAULT_STATE.model,
  name: DEFAULT_STATE.name,
};
const YEARS = [DEFAULT_STATE.year, DEFAULT_STATE.year + 5] as const;
const CONTENTS: readonly IContent[] = [0, 1].flatMap((year) =>
  [false, true].map((saved) => ({ year: year as YearIndex, saved })),
);

/** Fingerprints of each abstract content, built from plain state, not the store. */
function fingerprintTable(
  fingerprint: (state: typeof DEFAULT_STATE) => string,
) {
  const table = new Map<string, string>();
  for (const content of CONTENTS)
    table.set(
      fingerprint({
        ...DEFAULT_STATE,
        ...(content.saved ? SAVED_DESIGNATION : ORIGINAL_DESIGNATION),
        year: YEARS[content.year],
      }),
      contentKey(content),
    );
  return table;
}
const DRAFT_FINGERPRINTS = fingerprintTable(getUnitDraftFingerprint);
const LIBRARY_FINGERPRINTS = fingerprintTable(getUnitLibraryFingerprint);

const mockCreate = jest.mocked(customUnitApiService.create);
const mockSave = jest.mocked(customUnitApiService.save);
const renameTab = jest.fn();
const getTab = (tabId: string): TabInfo | undefined =>
  tabId === UNIT_ID
    ? {
        id: UNIT_ID,
        name: DEFAULT_STATE.name,
        tonnage: OPTIONS.tonnage,
        techBase: OPTIONS.techBase,
        unitType: UnitType.BATTLEMECH,
      }
    : undefined;

interface IOutstandingSave {
  readonly settle: (succeeded: boolean) => void;
  readonly outcome: Promise<LibrarySaveOutcome>;
}

interface IReplay {
  readonly store: ReturnType<typeof getStore>;
  /** Evidence from the final action only. */
  readonly outcome?: LibrarySaveOutcome;
  readonly creates: number;
  readonly overwrites: readonly unknown[];
  readonly renames: number;
}

function getStore() {
  const store = getUnitStore(UNIT_ID);
  if (!store) throw new Error('Unit store is not registered');
  return store;
}

async function replay(
  start: Start,
  actions: readonly Action[],
): Promise<IReplay> {
  clearAllStores(true);
  localStorage.clear();
  jest.clearAllMocks();
  createAndRegisterUnit(OPTIONS);
  if (start === 'clean') getStore().getState().markModified(false);
  // The editor's controls mount with the store.
  getUnitEditHistory(getStore());
  let outstanding: IOutstandingSave | null = null;
  let requests = 0;
  let outcome: LibrarySaveOutcome | undefined;
  for (const action of actions) {
    jest.clearAllMocks();
    outcome = undefined;
    const store = getStore();
    switch (action) {
      case 'edit':
        store
          .getState()
          .setYear(store.getState().year === YEARS[0] ? YEARS[1] : YEARS[0]);
        break;
      case 'undo':
        getUnitEditHistory(store).getState().undo();
        break;
      case 'redo':
        getUnitEditHistory(store).getState().redo();
        break;
      case 'save': {
        const version = ++requests;
        let settle: (succeeded: boolean) => void = () => undefined;
        const response = new Promise<{
          success: boolean;
          id: string;
          version: number;
        }>((resolve, reject) => {
          settle = (succeeded) =>
            succeeded
              ? resolve({ success: true, id: LIBRARY_ID, version })
              : reject(new Error('Library unavailable'));
        });
        mockCreate.mockImplementation(() => response as never);
        mockSave.mockImplementation(() => response as never);
        outstanding = {
          settle,
          outcome: saveUnitToLibrary({
            tabId: UNIT_ID,
            chassis: SAVED_DESIGNATION.chassis,
            variant: SAVED_DESIGNATION.model,
            overwriteId: store.getState().librarySave?.id,
            getTab,
            renameTab,
          }),
        };
        break;
      }
      case 'save-succeeds':
      case 'save-fails': {
        if (!outstanding) throw new Error(`${action} without a request`);
        outstanding.settle(action === 'save-succeeds');
        outcome = await outstanding.outcome;
        outstanding = null;
        break;
      }
      case 'reload':
        unregisterStore(UNIT_ID);
        getUnitEditHistory(hydrateOrCreateUnit(UNIT_ID, OPTIONS));
        break;
    }
  }
  return {
    store: getStore(),
    outcome,
    creates: mockCreate.mock.calls.length,
    overwrites: mockSave.mock.calls.map(([id]) => id),
    renames: renameTab.mock.calls.length,
  };
}

const designationOf = (state: UnitStore) => {
  const designation = {
    chassis: state.chassis,
    model: state.model,
    name: state.name,
  };
  if (JSON.stringify(designation) === JSON.stringify(SAVED_DESIGNATION))
    return 'saved';
  if (JSON.stringify(designation) === JSON.stringify(ORIGINAL_DESIGNATION))
    return 'original';
  return `mixed ${JSON.stringify(designation)}`;
};

const lookup = (table: Map<string, string>, fingerprint: string | undefined) =>
  fingerprint === undefined
    ? 'absent'
    : (table.get(fingerprint) ?? 'unknown content');

function observe(store: IReplay['store']) {
  const state = store.getState();
  const history = getUnitEditHistory(store).getState();
  const receipt = state.librarySave;
  const persisted =
    JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}').state ?? {};
  const durable = (s: Partial<UnitStore>) => ({
    year: s.year,
    chassis: s.chassis,
    model: s.model,
    name: s.name,
    isModified: s.isModified,
    librarySave: s.librarySave,
  });
  const status = getEditorSaveState({ store: 'battlemech', state });
  const yearIndex = YEARS.indexOf(state.year as (typeof YEARS)[number]);
  return {
    year: yearIndex === -1 ? `unexpected ${state.year}` : yearIndex,
    designation: designationOf(state),
    unitId: state.id,
    isModified: state.isModified,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undoLabel: history.undoLabel,
    redoLabel: history.redoLabel,
    current: lookup(DRAFT_FINGERPRINTS, getUnitDraftFingerprint(state)),
    receipt: receipt && {
      id: receipt.id,
      version: receipt.version,
      submitted: lookup(DRAFT_FINGERPRINTS, receipt.draftFingerprint),
      library: lookup(LIBRARY_FINGERPRINTS, receipt.fingerprint),
      writerVersion: receipt.writerVersion,
    },
    modification: status.modification,
    library: status.library.state,
    browserDraftMatchesMemory:
      JSON.stringify(durable(persisted)) === JSON.stringify(durable(state)),
  };
}

function expectedObservation(o: IOracle): ReturnType<typeof observe> {
  const submitted = receiptContent(o);
  const modified = modifiedOf(o);
  return {
    year: o.year,
    designation: o.saved ? 'saved' : 'original',
    unitId: UNIT_ID,
    isModified: modified,
    canUndo: o.past.length > 0,
    canRedo: o.future.length > 0,
    undoLabel: o.past.length > 0 ? 'Change Year' : null,
    redoLabel: o.future.length > 0 ? 'Change Year' : null,
    current: contentKey(o),
    receipt:
      o.receipt && submitted
        ? {
            id: LIBRARY_ID,
            version: o.receipt.version,
            submitted: contentKey(submitted),
            library: contentKey(submitted),
            writerVersion: LIBRARY_WRITER_VERSION,
          }
        : undefined,
    modification: modified ? 'modified' : 'clean',
    library: submitted
      ? sameContent(o, submitted)
        ? 'matched'
        : 'changed'
      : 'none',
    browserDraftMatchesMemory: true,
  };
}

function expectedOutcome(
  outcome: ExpectedOutcome,
): Partial<LibrarySaveOutcome> {
  switch (outcome.kind) {
    case 'saved':
      return {
        kind: 'saved',
        unitName: SAVED_DESIGNATION.name,
        version: outcome.version,
      };
    case 'saved-with-newer-edits':
      return {
        kind: 'saved-with-warning',
        unitName: SAVED_DESIGNATION.name,
        message: `Unit "${SAVED_DESIGNATION.name}" saved, but newer browser draft changes remain.`,
      };
    case 'failed':
      return { kind: 'failed', message: LIBRARY_SAVE_FAILED_MESSAGE };
  }
}

function checkReplay(run: IReplay, o: IOracle, step?: IOracleStep) {
  expect(observe(run.store)).toEqual(expectedObservation(o));
  if (!step) return;
  expect({ creates: run.creates, overwrites: run.overwrites }).toEqual({
    creates: step.request === 'create' ? 1 : 0,
    overwrites: step.request === 'overwrite' ? [LIBRARY_ID] : [],
  });
  if (step.outcome)
    expect(run.outcome).toMatchObject(expectedOutcome(step.outcome));
  else expect(run.outcome).toBeUndefined();
  expect(run.renames).toBe(step.outcome?.kind === 'saved' ? 1 : 0);
}

interface INode {
  readonly start: Start;
  readonly oracle: IOracle;
  readonly trace: readonly Action[];
}

async function explore() {
  const seen = new Set<string>();
  const queue: INode[] = [];
  const coverage = new Map<string, number>();
  let transitions = 0;
  const attempt = async (node: INode, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      throw new Error(
        `From the ${node.start} start after [${node.trace.join(', ')}]:\n${(error as Error).message}`,
      );
    }
  };
  for (const start of Object.keys(START) as Start[]) {
    const node: INode = { start, oracle: START[start], trace: [] };
    seen.add(oracleKey(node.oracle));
    queue.push(node);
    await attempt(node, async () =>
      checkReplay(await replay(start, []), node.oracle),
    );
  }
  for (let index = 0; index < queue.length; index++) {
    const node = queue[index];
    for (const action of enabledActions(node.oracle)) {
      const step = stepOracle(node.oracle, action);
      const next: INode = {
        start: node.start,
        oracle: step.next,
        trace: [...node.trace, action],
      };
      transitions++;
      await attempt(next, async () =>
        checkReplay(await replay(node.start, next.trace), step.next, step),
      );
      for (const tag of coverageTags(node.oracle, action, step.next))
        coverage.set(tag, (coverage.get(tag) ?? 0) + 1);
      const key = oracleKey(step.next);
      if (!seen.has(key)) {
        seen.add(key);
        queue.push(next);
      }
    }
  }
  return { states: seen.size, transitions, coverage };
}

afterEach(() => {
  clearAllStores(true);
  localStorage.clear();
});

describe('customizer undo, redo and library saves in every bounded interleaving', () => {
  it.each([false, true])(
    'never marks a replacement tab saved when the old request completes (new edit %s)',
    async (editAfterReopen) => {
      // Same tab ID, different registered store. Its browser draft must
      // also survive the previous instance's response.
      const actions: Action[] = ['save', 'reload'];
      if (editAfterReopen) actions.push('edit');
      const run = await replay('clean', [...actions, 'save-succeeds']);
      const reopened = editAfterReopen
        ? stepOracle(START.clean, 'edit').next
        : START.clean;
      expect(observe(run.store)).toEqual(expectedObservation(reopened));
      expect(run.outcome).toMatchObject({
        kind: 'saved-with-warning',
        message: expect.stringContaining('source tab is no longer open'),
      });
      expect(run.renames).toBe(0);
    },
  );

  it('keeps the draft modified with no invented receipt when a create lands but its reply is lost, then refuses a blind duplicate retry', async () => {
    clearAllStores(true);
    localStorage.clear();
    jest.clearAllMocks();
    createAndRegisterUnit(OPTIONS);
    const store = getStore();
    store.getState().markModified(false);
    getUnitEditHistory(store);
    store.getState().setYear(YEARS[1]);

    // First attempt: transport fails after the server already created the unit.
    mockCreate.mockRejectedValueOnce(new Error('network reset after write'));
    const first = await saveUnitToLibrary({
      tabId: UNIT_ID,
      chassis: SAVED_DESIGNATION.chassis,
      variant: SAVED_DESIGNATION.model,
      getTab,
      renameTab,
    });
    expect(first).toEqual({
      kind: 'failed',
      message: LIBRARY_SAVE_FAILED_MESSAGE,
    });
    expect(store.getState().librarySave).toBeUndefined();
    expect(observe(store)).toMatchObject({
      year: 1,
      designation: 'original',
      isModified: true,
      receipt: undefined,
      library: 'none',
      browserDraftMatchesMemory: true,
    });
    expect(renameTab).not.toHaveBeenCalled();

    // Retry without overwriteId hits the server's duplicate-name refusal.
    mockCreate.mockResolvedValueOnce({
      success: false,
      error: 'A custom unit with this name already exists.',
    } as never);
    const retry = await saveUnitToLibrary({
      tabId: UNIT_ID,
      chassis: SAVED_DESIGNATION.chassis,
      variant: SAVED_DESIGNATION.model,
      getTab,
      renameTab,
    });
    expect(retry).toEqual({
      kind: 'failed',
      message:
        'Failed to save unit: A custom unit with this name already exists.',
    });
    expect(mockSave).not.toHaveBeenCalled();
    expect(store.getState().librarySave).toBeUndefined();
    expect(observe(store)).toMatchObject({
      year: 1,
      designation: 'original',
      isModified: true,
      receipt: undefined,
      library: 'none',
      browserDraftMatchesMemory: true,
    });
    expect(renameTab).not.toHaveBeenCalled();
  });

  it('distinguishes every abstract content by draft and library fingerprint', () => {
    expect(new Set(DRAFT_FINGERPRINTS.values()).size).toBe(CONTENTS.length);
    expect(new Set(LIBRARY_FINGERPRINTS.values()).size).toBe(CONTENTS.length);
    expect(YEARS[0]).not.toBe(YEARS[1]);
    expect(ORIGINAL_DESIGNATION).not.toEqual(SAVED_DESIGNATION);
  });

  it('keeps identities, receipts, dirty state and history controls equal to the oracle', async () => {
    const { states, transitions, coverage } = await explore();
    // Fixed by the oracle's bounds; a change means the bounded space moved.
    expect({ states, transitions }).toEqual({
      states: EXPECTED_STATES,
      transitions: EXPECTED_TRANSITIONS,
    });
    const missing = REQUIRED_COVERAGE.filter((tag) => !coverage.get(tag));
    expect(missing).toEqual([]);
  }, 180_000);
});

const EXPECTED_STATES = 352;
const EXPECTED_TRANSITIONS = 1247;
const REQUIRED_COVERAGE = [
  'branch-clears-redo',
  'edit-back-to-baseline-is-clean',
  'unknown-baseline-stays-modified',
  'edit-during-save',
  'undo-during-save',
  'redo-during-save',
  'overwrite-request',
  'save-succeeds-for-current-draft',
  'save-succeeds-after-newer-edits',
  'save-replaces-receipt',
  'history-returns-to-receipt-clean',
  'history-leaves-receipt-modified',
  'failure-keeps-receipt',
  'failure-invents-no-receipt',
  'reload-keeps-receipt',
  'reload-loses-dirty-baseline',
  'reload-clears-history',
];
