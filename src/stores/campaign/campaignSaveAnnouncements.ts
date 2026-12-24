/**
 * What the windows of one browser tell each other about saved campaigns.
 * A window hears the others, never itself. Without BroadcastChannel (the
 * server, old browsers) nothing is sent and nothing is heard.
 */

const CHANNEL_NAME = 'mekstation-campaign-saves';

export interface ICampaignSaveAnnouncement {
  readonly campaignId: string;
  /** The saved row's version; absent for a campaign the server runs. */
  readonly version?: number;
}

let channel: BroadcastChannel | null = null;
const listeners = new Set<(saved: ICampaignSaveAnnouncement) => void>();

/** The one channel of this window, opened on first use. */
function openChannel(): BroadcastChannel | null {
  if (channel === null && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<ICampaignSaveAnnouncement>) => {
      if (typeof event.data?.campaignId !== 'string') return;
      [...listeners].forEach((listener) => listener(event.data));
    };
  }
  return channel;
}

/** Tells the other windows that a newer copy of a campaign is saved. */
export function announceCampaignSave(saved: ICampaignSaveAnnouncement): void {
  openChannel()?.postMessage(saved);
}

/** Calls `listener` for each save another window announces. */
export function onCampaignSavedElsewhere(
  listener: (saved: ICampaignSaveAnnouncement) => void,
): () => void {
  openChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
