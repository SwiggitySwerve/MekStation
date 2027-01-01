/** One socket's applied cursor, outstanding scoped page and single retry timer. */
import type {
  CampaignGrantProjectionPosition,
  IProjectCampaignStreamPage,
} from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { IDeliveryCursor } from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';

const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

export interface ICampaignGrantDeliveryControl {
  acceptsAck(cursor: IDeliveryCursor): boolean;
  acknowledge(cursor: IDeliveryCursor): void;
  stop(): void;
}

export class CampaignGrantProgress {
  /** Only a fully applied page can retire its journal position. */
  public position: CampaignGrantProjectionPosition | null = null;
  private outstanding: {
    readonly through: number;
    readonly position: CampaignGrantProjectionPosition;
  } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private delay = INITIAL_RETRY_MS;

  public constructor(
    public cursor: IDeliveryCursor | null,
    private readonly retry?: () => void,
  ) {}

  /** While a page is outstanding, wakes join the next retry or ACK. */
  public get waiting(): boolean {
    return this.timer !== null;
  }

  /** A successful send alone says nothing about what this device applied. */
  public sent(page: IProjectCampaignStreamPage): void {
    this.cursor ??= { deliveryEpochId: page.deliveryEpochId, afterSequence: 0 };
    const through =
      page.items.at(-1)?.deliverySequence ?? this.cursor.afterSequence;
    if (through <= this.cursor.afterSequence || !this.retry) {
      // Empty reads can advance the private position immediately. A projection-only
      // channel with no ACK store also consumes its pages synchronously.
      this.cursor = {
        deliveryEpochId: page.deliveryEpochId,
        afterSequence: through,
      };
      this.position = page.position;
      return;
    }
    this.outstanding = { through, position: page.position };
    this.schedule();
  }

  public acceptsAck(cursor: IDeliveryCursor): boolean {
    return (
      this.outstanding !== null &&
      this.cursor?.deliveryEpochId === cursor.deliveryEpochId &&
      cursor.afterSequence > this.cursor.afterSequence &&
      cursor.afterSequence <= this.outstanding.through
    );
  }

  /** A partial ACK keeps the previous position so a retry can re-read the suffix. */
  public acknowledge(cursor: IDeliveryCursor): void {
    if (!this.outstanding || !this.acceptsAck(cursor)) return;
    this.cursor = cursor;
    this.cancelTimer();
    this.delay = INITIAL_RETRY_MS;
    if (cursor.afterSequence === this.outstanding.through) {
      this.position = this.outstanding.position;
      this.outstanding = null;
    } else {
      this.schedule();
    }
  }

  public stop(): void {
    this.cancelTimer();
    this.outstanding = null;
  }

  private schedule(): void {
    if (this.timer !== null || !this.retry) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.delay = Math.min(this.delay * 2, MAX_RETRY_MS);
      this.retry?.();
    }, this.delay);
    this.timer.unref?.();
  }

  private cancelTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
