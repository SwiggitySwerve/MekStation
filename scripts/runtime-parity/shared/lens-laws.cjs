'use strict';
// The save lens laws the BattleMech reopen capture measures, over s = the committed source document, d1 = put(get(s), s)
// (what the real save writes), d2 = put(get(d1), d1) (the same save of the reopened unit) and v = get(s) (the loaded
// editor view, as its draft fingerprint). Pure: documents in, sorted `[{path, change}]` out, compared leaf by leaf
// through document-leaves.cjs with no default elision and no vocabulary normalisation. For L1 the capture first gives
// both documents the loader's own era, model and armor location names (document-names.ts), which the catalog and the save spell
// differently. A CommonJS file only so that both Node and the Jest capture can load it unchanged.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { leafDiff } = require('./document-leaves.cjs');

/** The only key no law compares; every entry names its reason. */
const LAW_EXEMPT_KEYS = Object.freeze([
  Object.freeze({ key: 'id', reason: 'a fresh UUID per load (unitLoader)' }),
]);

/** Top-level keys L1 leaves to the existing per-cell and per-mount facts (rawIdentityLosses, loadedMountLosses). */
const PER_CELL_AND_MOUNT_KEYS = Object.freeze(['criticalSlots', 'equipment']);

/** L1, GetPut no-loss: source leaves d1 lost or changed. Keys only d1 has are allowed. */
const documentLosses = (source, saved) =>
  leafDiff(source, saved, {
    skip: PER_CELL_AND_MOUNT_KEYS,
    exempt: LAW_EXEMPT_KEYS,
  });

/** L2, GetPut fixed point: every leaf where d2 differs from d1, in either direction. */
const saveDrift = (saved, resaved) =>
  leafDiff(saved, resaved, { exempt: LAW_EXEMPT_KEYS, added: true });

/**
 * L3, PutGet for v = get(s): every leaf where the reopened view's draft fingerprint differs from the loaded view's.
 * Both arguments are getEditorDraftFingerprint strings (canonical JSON).
 */
const viewDrift = (viewFingerprint, reopenedViewFingerprint) =>
  leafDiff(JSON.parse(viewFingerprint), JSON.parse(reopenedViewFingerprint), {
    exempt: LAW_EXEMPT_KEYS,
    added: true,
  });

module.exports = {
  LAW_EXEMPT_KEYS,
  PER_CELL_AND_MOUNT_KEYS,
  documentLosses,
  saveDrift,
  viewDrift,
};
