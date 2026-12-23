/**
 * What activating a replacement branch can invalidate. The server derives
 * and seals these entries (EventHistoryArtifactManifest).
 */

/**
 * Closed kind set. The storage CHECK list in
 * SQLiteService.artifactManifestKinds.migration is compile-checked against it.
 */
export type EventHistoryArtifactKind =
  | 'replay'
  | 'export'
  | 'checkpoint'
  | 'projection'
  | 'scenario'
  | 'encounter'
  | 'salvage'
  | 'contract'
  | 'external-effect';

/** One artifact an activation would invalidate. */
export interface IAffectedArtifact {
  readonly artifactKind: EventHistoryArtifactKind;
  readonly artifactId: string;
  /** The revision whose replacement makes this artifact stale. */
  readonly sourceRevision: number;
}
