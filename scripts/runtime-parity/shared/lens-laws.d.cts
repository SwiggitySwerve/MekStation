/** Types for lens-laws.cjs. */
export interface DocumentDifference {
  readonly path: string;
  readonly change: 'lost' | 'changed' | 'added';
}
type Document = Readonly<Record<string, unknown>>;

export const LAW_EXEMPT_KEYS: ReadonlyArray<{
  readonly key: string;
  readonly reason: string;
}>;
export const PER_CELL_AND_MOUNT_KEYS: readonly string[];
export function documentLosses(
  source: Document,
  saved: Document,
): DocumentDifference[];
export function saveDrift(
  saved: Document,
  resaved: Document,
): DocumentDifference[];
/** Both arguments are `getEditorDraftFingerprint` strings. */
export function viewDrift(
  viewFingerprint: string,
  reopenedViewFingerprint: string,
): DocumentDifference[];
