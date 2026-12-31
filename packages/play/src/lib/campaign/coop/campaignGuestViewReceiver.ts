import type { CampaignGuestView } from '@/types/multiplayer/Protocol';

import { logger } from '@/utils/logger';

export type ApplyGuestView = (
  view: CampaignGuestView,
) => boolean | Promise<boolean>;

/**
 * One socket receives one outstanding view. A failed install is tried again
 * on redelivery. A lost answer repeats the receipt alone, including when a
 * second copy arrived while the guest was still reading the saved campaign.
 */
export class CampaignGuestViewReceiver {
  private pending: CampaignGuestView | undefined;
  private applying = false;
  private appliedId: string | undefined;

  constructor(
    private readonly active: () => boolean,
    private readonly consumer: () => ApplyGuestView | undefined,
    private readonly confirm: (
      message: CampaignGuestView,
      repeated: boolean,
    ) => void,
  ) {}

  hasView(): boolean {
    return this.pending !== undefined || this.appliedId !== undefined;
  }

  /** Only the first arrival is news to ordinary frame observers. */
  receive(message: CampaignGuestView): boolean {
    if (!this.active()) return false;
    if (message.viewId === this.appliedId) {
      this.confirm(message, true);
      return false;
    }
    const first = !this.pending;
    this.pending ??= message;
    if (message.viewId === this.pending.viewId) void this.apply();
    return first;
  }

  /** The initial join may deliver a snapshot before the guest page mounts. */
  async apply(): Promise<void> {
    const message = this.pending;
    const consumer = this.consumer();
    if (!message || !consumer || this.applying || !this.active()) return;
    this.applying = true;
    try {
      if (!(await consumer(message)) || !this.active()) return;
      this.pending = undefined;
      this.appliedId = message.viewId;
      this.confirm(message, false);
    } catch (error) {
      logger.warn('Could not confirm the guest campaign view', error);
    } finally {
      this.applying = false;
      if (this.pending && this.pending !== message) void this.apply();
    }
  }
}
