/**
 * The browser stores a campaign and its roster under two keys, and a full
 * storage can take the one and refuse the other. The stored campaign then says
 * that the roster stored beside it is behind, so that the next page does not
 * take the old roster for the campaign's and save it over the server's.
 */

/**
 * What the stored roster lacks: changes of the page that wrote the campaign,
 * or also some that the server has.
 */
export type RosterCopyLag = 'page' | 'server';

let lag: RosterCopyLag | null = null;
/** This page shows the old roster too: it was read from the storage. */
let shown = false;

/** The storage does not have the roster on the page. */
let missing = false;

export const isRosterMissing = (): boolean => missing;

/** Nothing on the page is unsaved, so the server has its roster. */
export function noteRosterSaved(): void {
  missing = false;
}

/** What the campaign written now says of the roster stored beside it. */
export const rosterCopyLag = (): RosterCopyLag | null => lag;

/** The page read a stored campaign that says this. */
export function noteReadRosterLag(read: unknown): void {
  lag = read === 'page' || read === 'server' ? read : null;
  shown = lag !== null;
}

/** The page is about to show the server's roster. */
export function noteServerRoster(): void {
  shown = false;
}

/** The roster on the page was written to the storage, or did not fit. */
export function noteRosterWrite(stored: boolean): void {
  missing = !stored;
  if (!stored) lag ??= 'page';
  else if (!shown) lag = null;
}

/**
 * The page holds what the server has, or builds on it. A page that kept the
 * roster it read shows what is stored, so that copy is not behind any more.
 */
export function noteCampaignOnServer(): void {
  if (shown) lag = null;
  else if (lag) lag = 'server';
  shown = false;
}
