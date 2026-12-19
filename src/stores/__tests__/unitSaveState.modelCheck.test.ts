/**
 * Exhaustive interleavings of editor edits, browser-draft writes and one
 * outstanding library save, driven through the pure save-state owner
 * (transitionUnitSaveState). Ported from the TLA-ts audit's save and
 * save-transition models: docs/audits/2026-12-18-tla-ts.md and
 * docs/audits/2026-12-18-tla-ts/observations.json.
 *
 * Finite boundary: two draft contents (A, B), at most one library save in
 * flight, and two initial edit-history baselines (none, A). It proves the
 * owner's rules within that bound, not the production callers.
 *
 * Production completions go through recordUnitLibrarySave (mech store) and
 * getEditorLibrarySavePatch (every editor, via saveUnitToLibrary), not
 * through the 'librarySaved' event. Their delayed-completion cases are already
 * covered against real stores and are not duplicated here:
 * - src/stores/unit/__tests__/unitEditHistory.test.ts ('compares against the
 *   actual submitted save during a race'): recordUnitLibrarySave after a later
 *   edit stays modified, and undoing to the submitted content is clean.
 * - src/components/customizer/tabs/__tests__/unitLibrarySave.test.ts ('warns
 *   and keeps the draft dirty when newer edits arrived') and
 *   librarySaveOutcomes.characterization.test.tsx ('newer draft edits
 *   remain'): saveUnitToLibrary through getEditorLibrarySavePatch.
 * - src/stores/__tests__/nonMechSaveState.test.ts ('retains edits arriving
 *   during a save'): getEditorLibrarySavePatch for each non-mech family.
 * @spec openspec/specs/customizer-edit-recovery/spec.md
 */
import {
  formatModelCheckFailure,
  verifyStateMachine,
  type IStateMachineSpec,
} from '@/test-utils/stateMachineModelChecker';

import {
  createUnitLibrarySaveReceipt,
  getUnitSaveState,
  isUnitDraftModified,
  LIBRARY_WRITER_VERSION,
  transitionUnitSaveState,
  type ILibrarySaveReceipt,
  type SaveState,
} from '../unitSaveState';

type Draft = 'A' | 'B';

interface ISaveModel {
  /** Current editor content; its library bytes are `lib(draft)`. */
  readonly draft: Draft;
  /** Clean baseline the edit history held before any library save. */
  readonly cleanBaseline: Draft | undefined;
  /** Content submitted by the single in-flight library save. */
  readonly pending: Draft | null;
  /** Draft content of the last confirmed receipt (the store's librarySave). */
  readonly receiptDraft: Draft | undefined;
  readonly browser: SaveState['draft'];
  readonly save: SaveState;
}

type SaveAction =
  | 'edit'
  | 'begin-library-save'
  | 'library-saved'
  | 'library-failed'
  | 'browser-saved'
  | 'browser-failed';

const ACTIONS: readonly SaveAction[] = [
  'edit',
  'begin-library-save',
  'library-saved',
  'library-failed',
  'browser-saved',
  'browser-failed',
];

const lib = (draft: Draft) => `library-${draft}`;

/** The baseline unitEditHistory compares against. */
const baselineOf = (s: ISaveModel) => s.receiptDraft ?? s.cleanBaseline;

function initial(cleanBaseline: Draft | undefined): ISaveModel {
  return {
    draft: 'A',
    cleanBaseline,
    pending: null,
    receiptDraft: undefined,
    browser: 'pending',
    save: getUnitSaveState(
      { isModified: isUnitDraftModified(() => 'A', cleanBaseline) },
      lib('A'),
      'A',
    ),
  };
}

/**
 * `completionDraft` is what the caller reports as the current editor content
 * when a library save completes. The correct caller passes the live draft.
 */
function spec(
  completionDraft: (s: ISaveModel) => Draft,
): IStateMachineSpec<ISaveModel, SaveAction> {
  return {
    initialState: initial(undefined),
    extraInitialStates: [initial('A')],
    actions: ACTIONS,
    stateKey: (s) =>
      JSON.stringify([
        s.draft,
        s.cleanBaseline,
        s.pending,
        s.receiptDraft,
        s.browser,
        s.save,
      ]),
    step: (s, action) => {
      switch (action) {
        case 'edit': {
          const draft: Draft = s.draft === 'A' ? 'B' : 'A';
          return {
            ...s,
            draft,
            save: transitionUnitSaveState(s.save, {
              type: 'unitChanged',
              isModified: isUnitDraftModified(() => draft, baselineOf(s)),
              libraryFingerprint: lib(draft),
              draftFingerprint: draft,
            }),
          };
        }
        case 'begin-library-save':
          return s.pending === null ? { ...s, pending: s.draft } : null;
        case 'library-saved': {
          if (s.pending === null) return null;
          const receipt = createUnitLibrarySaveReceipt(
            { id: 'custom-unit', version: 1 },
            { draft: s.pending, library: lib(s.pending) },
          );
          const reported = completionDraft(s);
          return {
            ...s,
            pending: null,
            receiptDraft: s.pending,
            save: transitionUnitSaveState(s.save, {
              type: 'librarySaved',
              receipt,
              current: { draft: reported, library: lib(s.draft) },
            }),
          };
        }
        case 'library-failed':
          return s.pending === null
            ? null
            : {
                ...s,
                pending: null,
                save: transitionUnitSaveState(s.save, {
                  type: 'librarySaveFailed',
                }),
              };
        case 'browser-saved':
        case 'browser-failed': {
          const status = action === 'browser-saved' ? 'saved' : 'failed';
          return {
            ...s,
            browser: status,
            save: transitionUnitSaveState(s.save, {
              type: 'draftWriteCompleted',
              status,
            }),
          };
        }
      }
    },
    invariants: [
      {
        name: 'browser-result-is-only-the-last-browser-write',
        check: (s) => s.save.draft === s.browser,
      },
      {
        name: 'clean-only-against-a-known-equal-baseline',
        check: (s) =>
          s.save.modification ===
          (baselineOf(s) !== undefined && s.draft === baselineOf(s)
            ? 'clean'
            : 'modified'),
      },
      {
        name: 'receipt-records-the-submitted-content',
        check: (s) =>
          s.save.library.state === 'none'
            ? s.receiptDraft === undefined
            : s.receiptDraft !== undefined &&
              s.save.library.receipt.draftFingerprint === s.receiptDraft &&
              s.save.library.receipt.fingerprint === lib(s.receiptDraft) &&
              s.save.library.receipt.writerVersion === LIBRARY_WRITER_VERSION,
      },
      {
        name: 'library-matches-only-the-current-content',
        check: (s) =>
          s.save.library.state === 'none' ||
          s.save.library.state ===
            (s.draft === s.receiptDraft ? 'matched' : 'changed'),
      },
    ],
    transitionInvariants: [
      {
        name: 'library-failure-retains-every-fact',
        check: (from, action, to) =>
          action !== 'library-failed' || to.save === from.save,
      },
    ],
    checkDeadlocks: true,
  };
}

describe('unit save state under pending library saves', () => {
  it('keeps browser, library and modification facts honest in every interleaving', () => {
    const result = verifyStateMachine(spec((s) => s.draft));
    if (!result.proved) throw new Error(formatModelCheckFailure(result));
    expect(result.truncated).toBe(false);
    // Every combination is reachable and `save` is fixed by the other fields:
    // 2 baselines x 2 drafts x 3 pending x 3 receipts x 3 browser results.
    expect(result.statesExplored).toBe(108);
    // edit and both browser results are always enabled; begin-library-save in
    // the 36 idle states, library-saved and library-failed in the 72 pending
    // ones: 36 x 4 + 72 x 5.
    expect(result.transitionsExplored).toBe(504);
  });

  it('rejects a completion that reports the submitted draft as current', () => {
    // Caller mutant: the owner is unchanged, but the completing caller passes
    // the submitted draft where the live draft belongs. Same effect as the
    // audit's save and save-transition mutants: an edit made during the save
    // is shown as clean. The matching production mutants are killed by the
    // adapter tests listed in the file header.
    const result = verifyStateMachine(spec((s) => s.pending ?? s.draft));
    if (result.proved || result.reason === 'truncated')
      throw new Error('Expected an invariant violation');
    expect(result.violationName).toBe(
      'clean-only-against-a-known-equal-baseline',
    );
    expect(result.counterexample).toEqual([
      'begin-library-save',
      'edit',
      'library-saved',
    ]);
  });
});

describe('unit save state with legacy receipts and baselines', () => {
  // Receipts written before draft fingerprints also predate writer versions.
  const legacy: ILibrarySaveReceipt = {
    id: 'custom-unit',
    version: 1,
    fingerprint: lib('A'),
  };
  const hydrated = (receipt: ILibrarySaveReceipt, isModified?: boolean) =>
    getUnitSaveState({ isModified, librarySave: receipt }, lib('A'), 'A');

  it.each([false, true])(
    'keeps a receipt without a draft fingerprint unknown when the editor reports isModified %s',
    (isModified) => {
      const next = transitionUnitSaveState(hydrated(legacy), {
        type: 'unitChanged',
        isModified,
        libraryFingerprint: lib('A'),
        draftFingerprint: 'A',
      });
      expect(next).toEqual({
        modification: isModified ? 'modified' : 'clean',
        draft: 'pending',
        library: { state: 'unknown', receipt: legacy },
      });
    },
  );

  it('does not invent a clean baseline when a confirmed save carries no draft fingerprint', () => {
    expect(
      transitionUnitSaveState(hydrated(legacy, false), {
        type: 'librarySaved',
        receipt: legacy,
        current: { draft: 'A', library: lib('A') },
      }),
    ).toEqual({
      modification: 'modified',
      draft: 'pending',
      library: { state: 'unknown', receipt: legacy },
    });
  });

  it.each([undefined, 0, LIBRARY_WRITER_VERSION - 1])(
    'reports an edit on a writer-%s receipt as changed, then older-writer once undone',
    (writerVersion) => {
      const older = createUnitLibrarySaveReceipt(
        { id: 'custom-unit', version: 1 },
        { draft: 'A', library: 'older-writer-bytes' },
      );
      const receipt = { ...older, writerVersion };
      const loaded = hydrated(receipt, false);
      expect(loaded.library.state).toBe('saved-older-writer');
      const edited = transitionUnitSaveState(loaded, {
        type: 'unitChanged',
        isModified: true,
        libraryFingerprint: lib('B'),
        draftFingerprint: 'B',
      });
      expect(edited).toEqual({
        modification: 'modified',
        draft: 'pending',
        library: { state: 'changed', receipt },
      });
      const undone = transitionUnitSaveState(edited, {
        type: 'unitChanged',
        isModified: false,
        libraryFingerprint: lib('A'),
        draftFingerprint: 'A',
      });
      expect(undone).toEqual(loaded);
    },
  );
});
