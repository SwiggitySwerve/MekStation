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
      if (typeof event.data?.campaignId === 'string')
        hearCampaignSave(event.data);
    };
  }
  return channel;
}

/** Tells the other windows that a newer copy of a campaign is saved. */
export function announceCampaignSave(saved: ICampaignSaveAnnouncement): void {
  openChannel()?.postMessage(saved);
}

/**
 * Acts on a save made elsewhere: one another window announced, or one the
 * server named when it refused this window as out of date.
 */
export function hearCampaignSave(saved: ICampaignSaveAnnouncement): void {
  [...listeners].forEach((listener) => listener(saved));
}

/** Calls `listener` for each save made elsewhere that this window hears of. */
export function onCampaignSavedElsewhere(
  listener: (saved: ICampaignSaveAnnouncement) => void,
): () => void {
  openChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
