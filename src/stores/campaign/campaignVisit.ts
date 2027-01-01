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
let openedId: string | undefined;

/** The campaign store calls this for every change of its state. */
export function noteOpenCampaign(
  next: IOpenCampaign,
  previous: IOpenCampaign,
): void {
  if (next.campaign?.id === previous.campaign?.id) return;
  openedId = next.campaign?.id;
  visit += 1;
}

/**
 * Stay on this visit. An action that first has to open a campaign may
 * enter that one directly, but never by way of another campaign.
 */
export function whileOpen(opening?: string): () => boolean {
  const started = visit;
  return () =>
    started === visit ||
    (opening !== undefined && visit === started + 1 && openedId === opening);
}

/** The campaign the player last asked for, whether or not it could be opened. */
let wanted: string | null = null;
/** Grows each time the player asks for another campaign than the last one. */
let turn = 0;

/** The player asks for `id`, to open it or to stay on it. */
export function noteWanted(id: string): void {
  if (id === wanted) return;
  wanted = id;
  turn += 1;
}

let askedFor: string | null = null;

/**
 * A load of `id` was asked for while `open` was open, or, with null, the last
 * one is over. Reading the open campaign again is no wish of the player.
 */
export function noteAskedFor(id: string | null, open?: string): void {
  askedFor = id;
  if (id !== null && id !== open) noteWanted(id);
}

/** Whether the last load asked for, of any campaign, is still under way. */
export const isReading = (): boolean => askedFor !== null;

/**
 * Whether the player has already asked for another campaign than `id`, which is
 * still being read. The last campaign asked for wins, so reading `id` again for
 * something that was started there would keep the other one from opening.
 */
export const isOpeningAnother = (id: string): boolean =>
  askedFor !== null && askedFor !== id;

/**
 * The player asks for `id`: true until they ask for another campaign, also if
 * that one does not open or `id` is asked for again after it.
 */
export function whileAsked(id: string): () => boolean {
  noteWanted(id);
  const asked = turn;
  return () => asked === turn;
}

/**
 * The player asks for `id`, which opens after a wait: true until they ask for
 * another campaign. Only the read already under way may still arrive first.
 */
export function whileWanted(id: string): () => boolean {
  const isAsked = whileAsked(id);
  const isHere = whileOpen(askedFor ?? undefined);
  return () => isAsked() && isHere();
}

/**
 * The player starts something in the open campaign `id`: true for this visit,
 * until they ask for another campaign, also if that one does not open.
 */
export function whileStaying(id: string): () => boolean {
  noteWanted(id);
  const asked = turn;
  const isHere = whileOpen();
  return () => asked === turn && isHere() && !isOpeningAnother(id);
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
