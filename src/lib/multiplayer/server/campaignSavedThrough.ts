/**
 * The log revision a live co-op campaign's saved row includes (row 2.3.61).
 *
 * The baseline a (re)connecting host folds carries it, so a host whose row
 * is behind the server log reads "Unsaved changes" after a full reload,
 * not "Saved". Without it a host that leaves before its next save loses
 * every command the log holds in memory past the row.
 *
 * How the row moves depends on the campaign's authority:
 * - Journal-native: every committed command rewrites the row inside its
 *   append transaction (U35e), and every host save appends a checkpoint.
 *   The row includes the head at every moment, so the answer is the head.
 *   That is the same as recording it on each committed command, without a
 *   hook in each commit path.
 * - Snapshot authority: a command commits to the log only. The row moves
 *   when a host save lands, and then holds what the host's envelope held:
 *   the log through the fold sequence the save names.
 */
export class CampaignSavedThrough {
  /** Snapshot authority: what the row holds; null until the host opened. */
  private recorded: number | null = null;

  constructor(private readonly isJournalNative: () => boolean = () => false) {}

  /**
   * The host opened at `head`. It registered from the campaign as saved,
   * so the row holds everything up to here.
   */
  noteOpened(head: number): void {
    this.recorded ??= head;
  }

  /**
   * A host save landed. Its envelope held the log through `foldSequence`,
   * never past `head`. A save that names no fold sequence was built from
   * the loaded row plus local edits, so the row holds what it did before.
   */
  noteSaved(foldSequence: number | undefined, head: number): void {
    if (foldSequence !== undefined) {
      this.recorded = Math.min(foldSequence, head);
    }
  }

  /** The revision the saved row includes while the log is at `revision`. */
  at(revision: number): number {
    if (this.isJournalNative()) return revision;
    return Math.min(this.recorded ?? revision, revision);
  }
}
