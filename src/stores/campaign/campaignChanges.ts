/** A window acknowledges a saved row by asking for changes after that row. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { CAMPAIGN_CHANGES_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';

import { whileOpen } from './campaignVisit';

type Source = Pick<SerializedCampaign, 'campaignId' | 'instanceId'>;

export interface ICampaignCursor extends Source {
  readonly version: number;
  /** Solo has no bearer. Null waits for a valid sign-in as the host. */
  readonly authorization?: string | null;
}

interface ICampaignSubscriber {
  cursor(): ICampaignCursor | null;
  notice(source: Source, version: number): void;
  canRead(): boolean;
  discover(
    cursor: ICampaignCursor,
    signal: AbortSignal,
  ): Promise<Response | null>;
  read(
    cursor: ICampaignCursor,
    minimumVersion: number,
    signal: AbortSignal,
  ): Promise<boolean>;
}

let supported: Source | null = null;
let wake: (() => void) | undefined;

/** An interrupted write can consult the capability of its own source only. */
export function campaignChangesSupported(
  campaignId: string,
  instanceId: string | null | undefined,
): boolean {
  return !!instanceId && sameSource({ campaignId, instanceId }, supported);
}

/** Older servers do not offer this subscription. */
export function offersCampaignChanges(
  response: Pick<Response, 'headers'>,
): boolean {
  return response.headers?.get?.(CAMPAIGN_CHANGES_HEADER) === '1';
}

/** An ordinary authorized response opts in just this saved campaign and source. */
export function noteCampaignChangesSupport(
  { campaignId, instanceId }: Source,
  response: Pick<Response, 'headers'>,
): void {
  if (offersCampaignChanges(response)) {
    supported = { campaignId, instanceId };
  } else if (campaignChangesSupported(campaignId, instanceId)) {
    supported = null;
  } else {
    return;
  }
  wake?.();
}

function sameSource(a: Source | null, b: Source | null): boolean {
  return (
    !!a && !!b && a.campaignId === b.campaignId && a.instanceId === b.instanceId
  );
}

function sameCursor(
  cursor: ICampaignCursor,
  other: ICampaignCursor | null,
): boolean {
  return (
    !!other &&
    sameSource(cursor, other) &&
    cursor.version === other.version &&
    cursor.authorization === other.authorization
  );
}

/** The server waits at most 20 seconds. Bound both the fetch and its body. */
const READ_TIMEOUT_MS = 30_000;
const RETRY_MS = [1000, 2000, 5000, 15_000, 30_000] as const;

async function poll(cursor: ICampaignCursor, signal: AbortSignal) {
  const { campaignId, instanceId, version, authorization } = cursor;
  const query = new URLSearchParams({
    after: String(version),
    instance: instanceId,
  });
  const response = await fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}/changes?${query}`,
    {
      cache: 'no-store',
      signal,
      headers: {
        ...lifecycleRulesRequestHeaders(),
        ...(authorization && { Authorization: authorization }),
      },
    },
  );
  if (response.status === 204) return 'quiet';
  if ([401, 403, 404, 409, 426].includes(response.status)) return 'denied';
  if (response.status !== 200) return 'retry';
  const change = (await response.json()) as ICampaignCursor | null;
  return change &&
    sameSource(change, cursor) &&
    Number.isSafeInteger(change.version) &&
    change.version > version
    ? change.version
    : 'retry';
}

/** One request, retry, or deferred notice per visible visit. */
export function listenForCampaignChanges(subscriber: ICampaignSubscriber): {
  sync(): void;
  peerSaved(campaignId: string, version: number): void;
  stop(): void;
} {
  let bound: ICampaignCursor | null = null;
  let stillOpen = whileOpen();
  let active: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = 0;
  let failures = 0;
  let denied = false;
  // An old server need only be asked once after this host signs in.
  let checkedHost: { cursor: ICampaignCursor; open: () => boolean } | undefined;
  let closed = false;
  let hidden = false;
  let offline = navigator.onLine === false;

  function cancel(): void {
    clearTimeout(timer);
    timer = undefined;
    active?.abort();
    active = null;
  }

  function later(ms: number): void {
    timer = setTimeout(() => {
      timer = undefined;
      sync();
    }, ms);
  }

  function retry(): void {
    // Ask again from the installed cursor, so a revoked viewer stops here
    // and a newer row can supersede a failed read.
    pending = 0;
    later(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
  }

  async function run(cursor: ICampaignCursor): Promise<void> {
    const started = Date.now();
    const request = new AbortController();
    active = request;
    timer = setTimeout(() => {
      cancel();
      retry();
    }, READ_TIMEOUT_MS);
    let answer: Awaited<ReturnType<typeof poll>> | Response = 'retry';
    try {
      if (!sameSource(cursor, supported)) {
        checkedHost = { cursor, open: stillOpen };
        answer =
          (await subscriber.discover(cursor, request.signal)) ?? 'denied';
      } else if (pending) {
        // Only an installed record changes the bound cursor. A successful
        // promise alone is no reason to advance or immediately read again.
        await subscriber.read(cursor, pending, request.signal);
      } else {
        answer = await poll(cursor, request.signal);
      }
    } catch {
      // No answer or malformed JSON. Keep the installed cursor.
    }
    if (active !== request) return;
    clearTimeout(timer);
    timer = undefined;
    active = null;
    if (!stillOpen() || !sameCursor(cursor, subscriber.cursor())) {
      sync();
      return;
    }
    if (typeof answer === 'object') {
      noteCampaignChangesSupport(cursor, answer);
      return;
    }
    if (typeof answer === 'number') {
      pending = answer;
      subscriber.notice(cursor, answer);
    } else if (answer === 'denied') {
      denied = true;
    } else if (answer === 'retry') {
      retry();
      return;
    } else {
      failures = 0;
      // A broken proxy that returns immediately must not spin the loop.
      if (Date.now() - started < 1000) {
        later(1000);
        return;
      }
    }
    sync();
  }

  function sync(): void {
    if (closed) return;
    if (checkedHost && !checkedHost.open()) checkedHost = undefined;
    const current =
      !offline && !hidden && document.visibilityState !== 'hidden'
        ? subscriber.cursor()
        : null;
    // A host can receive its credentials after the ordinary GET has finished.
    const offered = sameSource(current, supported);
    const next =
      offered || current?.authorization !== undefined ? current : null;
    if (!next || !stillOpen() || !sameCursor(next, bound)) {
      cancel();
      bound = next;
      stillOpen = whileOpen();
      failures = pending = 0;
      denied = false;
    }
    if (!next || active || timer !== undefined) return;
    if (
      next.authorization === null ||
      denied ||
      (!offered &&
        checkedHost &&
        sameSource(next, checkedHost.cursor) &&
        next.authorization === checkedHost.cursor.authorization)
    ) {
      // A second window can receive the host's sign-in without a store change.
      if (next.authorization !== undefined) later(5000);
      return;
    }
    if (!pending || subscriber.canRead()) void run(next);
  }

  function online(): void {
    offline = false;
    sync();
  }
  function disconnected(): void {
    offline = true;
    sync();
  }
  function hide(): void {
    hidden = true;
    sync();
  }
  function show(): void {
    hidden = false;
    sync();
  }

  wake = () => {
    denied = false;
    sync();
  };
  window.addEventListener('online', online);
  window.addEventListener('offline', disconnected);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    sync,
    peerSaved(campaignId, version): void {
      // A page in this browser can wake the guarded reader early. It cannot
      // bypass its checks, prompt a receipt or count as another applied row.
      if (
        closed ||
        !stillOpen() ||
        bound?.campaignId !== campaignId ||
        denied ||
        pending ||
        bound.authorization === null
      )
        return;
      cancel();
      pending = version;
      sync();
    },
    stop(): void {
      closed = true;
      wake = undefined;
      cancel();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', disconnected);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      document.removeEventListener('visibilitychange', sync);
    },
  };
}
