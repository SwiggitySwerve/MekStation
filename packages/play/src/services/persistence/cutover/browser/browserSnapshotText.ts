/**
 * The text of a snapshot, written while the snapshot is read. Joined together
 * the parts are exactly `JSON.stringify` of the whole: every list of a
 * snapshot is followed by nothing but the proof of what holds it.
 */

/** Resolves when the part is stored and the next one may come. */
export type WritePart = (part: string) => Promise<void>;

/** Characters gathered before they are written. */
const PART_SIZE = 1 << 20;

export class SnapshotText {
  private pending = '';
  private separator = '';
  /** True once a part could not be written. */
  failed = false;

  constructor(private readonly write: WritePart) {}

  /** Starts an object whose last field but the proof is the list `list`. */
  open(head: object, list: string): void {
    this.item({ ...head, [list]: [] });
    this.pending = this.pending.slice(0, -']}'.length);
    this.separator = '';
  }

  /** Adds an item to the list opened last. */
  item(value: object): void {
    this.pending += this.separator + JSON.stringify(value);
    this.separator = ',';
  }

  /** Ends the list opened last, and the object that holds it. */
  close(proof: string): void {
    this.pending += `],"proof":${JSON.stringify(proof)}}`;
    this.separator = ',';
  }

  /** Writes what is gathered, once that is enough for a part. */
  writeFull(): Promise<void> | null {
    return this.pending.length < PART_SIZE ? null : this.writeRest();
  }

  async writeRest(): Promise<void> {
    const part = this.pending;
    this.pending = '';
    try {
      await this.write(part);
    } catch (error) {
      this.failed = true;
      throw error;
    }
  }
}
