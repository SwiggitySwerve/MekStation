/** What the pilot store asks of the server, and how its answers go into the list. */
import type { IPilot } from '@/types/pilot';

import { withPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import { generateUUID, isValidUUID } from '@/utils/uuid';

/** A request in flight whose answer holds pilots as the server had them. */
export interface IPilotRead {
  /** A load of the whole list. */
  readonly list: boolean;
  /**
   * The pilots whose awards may have changed on the server while it was out,
   * or that hold awards no save carries yet: an award save was in flight or a
   * grant unsaved when it was sent, or either started since.
   */
  readonly awardsChanging: Set<string>;
  /** The pilots shown from another answer, or removed, since it was sent. */
  readonly changed: Set<string>;
}

/**
 * `pilot`, with the vault's awards and battle records besides their own when the
 * read may have missed them. The server can hold some the vault lacks: those of
 * a day whose save got no answer.
 */
export function withVaultAwards(
  pilot: IPilot,
  { awardsChanging }: IPilotRead,
  held: IPilot | undefined,
): IPilot {
  if (!held || held === pilot || !awardsChanging.has(pilot.id)) return pilot;
  return withPilotRecords(pilot, held);
}

/** As SQLite compares text: by code point. */
function compareText(a: string, b: string): number {
  const [left, right] = [Array.from(a), Array.from(b)];
  const at = left.findIndex((char, i) => char !== right[i]);
  if (at < 0) return left.length - right.length;
  return (left[at].codePointAt(0) ?? 0) - (right[at]?.codePointAt(0) ?? -1);
}

/** The order of `GET /api/pilots`: by name, the older of two equals first. */
export const inListOrder = (pilots: readonly IPilot[]): IPilot[] =>
  [...pilots].sort(
    (a, b) =>
      compareText(a.name, b.name) || compareText(a.createdAt, b.createdAt),
  );

export interface IPilotChange {
  readonly id: string;
  readonly path: string;
  readonly init: RequestInit;
  /** The change deletes the pilot. */
  readonly removes?: boolean;
  /**
   * For a purchase: what it asks for. It is sent again when its answer is lost,
   * because its id makes the server count it once.
   */
  readonly purchase?: string;
  /**
   * For any other change: whether it was stored, asked when its answer was lost: from the
   * pilot as the server has them now (null when it has none) and as they were
   * shown when the change was sent.
   */
  readonly stored?: (now: IPilot | null, before: IPilot | undefined) => boolean;
}

/** The ids of purchases that got no answer yet, by what they ask for. */
export const unansweredPurchases = new Map<string, string>();

/**
 * A request that takes experience from a pilot. Until it is answered, asking
 * for the same again is the same purchase and takes the same id.
 */
export function pilotPurchase(
  id: string,
  route: string,
  request: object,
): IPilotChange {
  const path = `/api/pilots/${id}/${route}`;
  const purchase = `${path} ${JSON.stringify(request)}`;
  // Roster training reserves its id in browser storage before paying, so
  // another page can still ask the server what happened to that purchase.
  const purchaseId =
    'purchaseId' in request &&
    typeof request.purchaseId === 'string' &&
    isValidUUID(request.purchaseId)
      ? request.purchaseId
      : (unansweredPurchases.get(purchase) ?? generateUUID());
  unansweredPurchases.set(purchase, purchaseId);
  const init = jsonRequest('POST', { ...request, purchaseId });
  return { id, path, init, purchase };
}

export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
