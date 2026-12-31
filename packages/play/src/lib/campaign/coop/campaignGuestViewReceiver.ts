import type {
  CampaignGuestView,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { logger } from '@/utils/logger';

export type ApplyGuestView = (
  view: CampaignGuestView,
) => boolean | Promise<boolean>;

/**
 * What one connection can say about the campaign the guest is shown.
 * `current`: everything the server handed over on it is installed.
 * `unconfirmed`: the server hands over views without asking for a receipt, so
 * nothing tells whether one is missing. `waiting`: a view is still owed.
 */
export type GuestDelivery = 'waiting' | 'unconfirmed' | 'current';

/**
 * Where one socket stands with the campaign. `owed`: the server asks for
 * receipts, and what it owes since the join is not all installed.
 * `installing`: it was, and one newer view is outstanding.
 */
export type GuestDeliveryPhase =
  | 'joining'
  | 'refused'
  | 'unconfirmed'
  | 'owed'
  | 'current'
  | 'installing';

/**
 * `beat`: a sign of life, which a refused join is sent too. `served`: a frame
 * without a receipt that only an accepted join is sent. `view`: one with a
 * receipt arrived. `installed`: it is applied. `settled`: it is applied, and
 * it was the last that the join was owed.
 */
export type GuestDeliveryEvent =
  | 'refusal'
  | 'beat'
  | 'served'
  | 'view'
  | 'installed'
  | 'settled';

/** Every accepted step; any other event leaves the phase as it is. */
const STEPS: Readonly<
  Record<
    GuestDeliveryPhase,
    Partial<Record<GuestDeliveryEvent, GuestDeliveryPhase>>
  >
> = {
  joining: {
    refusal: 'refused',
    beat: 'unconfirmed',
    served: 'unconfirmed',
    view: 'owed',
  },
  refused: { served: 'unconfirmed', view: 'owed' },
  unconfirmed: { view: 'owed' },
  owed: { settled: 'current' },
  current: { view: 'installing' },
  installing: { installed: 'current', settled: 'current' },
};

export function nextGuestDeliveryPhase(
  phase: GuestDeliveryPhase,
  event: GuestDeliveryEvent,
): GuestDeliveryPhase {
  return STEPS[phase][event] ?? phase;
}

/**
 * One socket receives one outstanding view. A failed install is tried again
 * on redelivery. A lost answer repeats the receipt alone, including when a
 * second copy arrived while the guest was still reading the saved campaign.
 */
export class CampaignGuestViewReceiver {
  private pending: CampaignGuestView | undefined;
  private applying = false;
  private appliedId: string | undefined;
  private resumed = false;
  private phase: GuestDeliveryPhase = 'joining';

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

  /** The join was sent; `resumed` when it named the last installed view. */
  joined(resumed: boolean): void {
    this.resumed = resumed;
  }

  /**
   * Hears a frame that asks for no receipt. An older server may answer a join
   * that missed nothing with a beat alone, but a refused join is beaten too.
   */
  heard({ kind }: IServerMessage): void {
    if (kind === 'Error' || kind === 'Close') this.step('refusal');
    else if (kind === 'Heartbeat') this.step('beat');
    else if (
      kind === 'MatchResumed' ||
      kind === 'CampaignSnapshot' ||
      kind === 'CampaignEvent'
    )
      this.step('served');
  }

  private step(event: GuestDeliveryEvent): void {
    this.phase = nextGuestDeliveryPhase(this.phase, event);
  }

  delivery(): GuestDelivery {
    if (!this.active()) return 'waiting';
    return this.phase === 'current' || this.phase === 'unconfirmed'
      ? this.phase
      : 'waiting';
  }

  /**
   * A first join opens with a full baseline. A resumed one is sent what it
   * missed and then, even if that is nothing, a bare refresh: only the refresh
   * says that nothing before it is missing.
   */
  private settles(message: CampaignGuestView): boolean {
    return (
      message.kind === 'CampaignForcesChanged' ||
      (!this.resumed && message.event.type === 'CampaignSnapshotPublished')
    );
  }

  /** Only the first arrival is news to ordinary frame observers. */
  receive(message: CampaignGuestView): boolean {
    if (!this.active()) return false;
    if (message.viewId === this.appliedId) {
      this.confirm(message, true);
      return false;
    }
    this.step('view');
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
      this.step(this.settles(message) ? 'settled' : 'installed');
      this.confirm(message, false);
    } catch (error) {
      logger.warn('Could not confirm the guest campaign view', error);
    } finally {
      this.applying = false;
      if (this.pending && this.pending !== message) void this.apply();
    }
  }
}
