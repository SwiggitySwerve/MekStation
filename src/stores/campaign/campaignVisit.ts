/**
 * Which visit of a campaign the page is on. A visit starts when a campaign is
 * put on the page and ends when another one, or none, takes its place. A
 * campaign that is opened again was read again, so that is a new visit.
 *
 * Every answer, mark and message that is used after a wait belongs to the
 * visit it was asked in. Take `whileOpen()` before the wait, ask it after.
 */
import { toast } from '@/components/shared/Toast';

interface IOpenCampaign {
  readonly campaign: { readonly id: string } | null;
}

let visit = 0;

/** The campaign store calls this for every change of its state. */
export function noteOpenCampaign(
  next: IOpenCampaign,
  previous: IOpenCampaign,
): void {
  if (next.campaign?.id !== previous.campaign?.id) visit += 1;
}

/** True for as long as the page stays on the visit it is on now. */
export function whileOpen(): () => boolean {
  const started = visit;
  return () => started === visit;
}

/** Why something asked for in a campaign was not done after it was left. */
export const CAMPAIGN_LEFT =
  'Another campaign was opened before this was finished.';

/**
 * Tells the player that something they started was not done because they opened
 * another campaign first: the page that would have said so is gone. Returns the
 * reason for the caller.
 */
export function tellCampaignLeft(): string {
  toast({
    message:
      'Your last action in the campaign you left was not carried out, because you opened another campaign before it was finished. Open that campaign again and repeat it.',
    variant: 'warning',
    duration: 7000,
  });
  return CAMPAIGN_LEFT;
}
