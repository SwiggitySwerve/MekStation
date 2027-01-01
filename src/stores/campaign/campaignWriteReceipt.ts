import type { ICampaignWriteSettlement } from '@/lib/campaign/persistence/campaignDelivery';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { generateUUID } from '@/utils/uuid';

import {
  campaignChangesSupported,
  offersCampaignChanges,
} from './campaignChanges';
import { putCampaignSave, releaseOnAbort } from './campaignSaveRequest';

/** A notice is a reason to check the server, never proof of a save. */
type ReceiptCheck = (instanceId: string, version: number) => void;
const pending = new Map<string, Set<ReceiptCheck>>();

export function checkPendingCampaignWrite(
  campaignId: string,
  instanceId: string,
  version: number,
): void {
  pending.get(campaignId)?.forEach((check) => check(instanceId, version));
}

interface IWriteSource {
  readonly campaignId: string;
  readonly rootForceId: string;
  readonly instanceId?: string | null;
}

/** The server assigns an instance on creation. Later writes must stay on that source. */
export function matchesCampaignWriteSource(
  record: SerializedCampaign,
  expected: IWriteSource,
): boolean {
  return (
    record?.campaignId === expected.campaignId &&
    record.body?.id === expected.campaignId &&
    record.body.rootForceId === expected.rootForceId &&
    record.authority?.role === 'source' &&
    typeof record.instanceId === 'string' &&
    record.instanceId.length > 0 &&
    (expected.instanceId == null ||
      record.instanceId === expected.instanceId) &&
    Number.isSafeInteger(record.version) &&
    record.version > 0
  );
}

/**
 * The server echoes both fields on an accepted PUT or an authorized GET
 * with the correct digest. A partial receipt is never a legacy answer.
 */
export function campaignWriteEvidence(
  response: Response,
  id: string | undefined,
  writeVersion: number,
): 'missing' | 'invalid' | 'verified' {
  const accepted = response.headers?.get?.(CAMPAIGN_WRITE_ID_HEADER);
  const version = response.headers?.get?.(CAMPAIGN_WRITE_VERSION_HEADER);
  if (accepted == null && version == null) return 'missing';
  return id && accepted === id && version === String(writeVersion)
    ? 'verified'
    : 'invalid';
}

interface ICampaignWrite {
  readonly id: string;
  readonly savedAt: string;
  readonly json: string;
}

interface ICommandWrites {
  /** Every ID that can store the command: its own and those of its carriers. */
  readonly ids: Set<string>;
  last?: { readonly write: ICampaignWrite; readonly context: string };
  /** The save queue up to the last carrier: it ends with that one's result. */
  carriers?: Promise<unknown>;
  settling: boolean;
  /** How many of the IDs the server has spent. */
  spent: number;
}

/** The writes of a command. They go with the command. */
const commandWrites = new WeakMap<object, ICommandWrites>();

function writesOf(command: object): ICommandWrites {
  let writes = commandWrites.get(command);
  if (!writes) {
    writes = { ids: new Set(), settling: false, spent: 0 };
    commandWrites.set(command, writes);
  }
  return writes;
}

/**
 * The write to send for `command`: one save or trade and its own retries. A
 * retry gets the ID and the bytes of the write before it when only the time of
 * saving would differ and `context` (sign-in, source, edits) is the same.
 * Otherwise it is a new write.
 */
export function campaignWriteFor(
  command: object,
  savedAt: string,
  context: readonly unknown[],
  jsonAt: (savedAt: string) => string,
): ICampaignWrite {
  const writes = writesOf(command);
  const { last } = writes;
  const now = JSON.stringify(context);
  if (last?.context === now && jsonAt(last.write.savedAt) === last.write.json)
    return last.write;
  const write = { id: generateUUID(), savedAt, json: jsonAt(savedAt) };
  writes.last = { write, context: now };
  writes.ids.add(write.id);
  return write;
}

/**
 * Another save sends the whole campaign with `trade` still in it, under an ID
 * of its own. That write can store the trade too, even after its own edit is
 * taken back, so it is settled with the trade. `queue` ends with that save.
 */
export function noteTradeCarrier(
  trade: object,
  id: string,
  queue: Promise<unknown>,
): void {
  const writes = writesOf(trade);
  writes.ids.add(id);
  writes.carriers = queue;
}

/** From here on no other save may carry `trade`: its ID would come too late. */
export function isSettlingWrites(trade: object): boolean {
  return !!commandWrites.get(trade)?.settling;
}

/**
 * Settle the writes of `command` once no carrier waits for its answer any more:
 * spending the ID of one would refuse the edit it was sent for.
 */
export async function settleCampaignWrites(
  source: IWriteSource,
  command: object,
  headers: Readonly<Record<string, string>>,
): Promise<ICampaignWriteSettlement['outcome'] | undefined> {
  const writes = commandWrites.get(command);
  if (!writes) return;
  writes.settling = true;
  await writes.carriers;
  return askCampaignWrites(source, command, headers);
}

/**
 * Ask the server whether it stored a write of `command`. If not, it refuses
 * every one of them from now on, also one that is still on its way. `undefined`
 * without its word: no answer, a refusal, or a server that cannot tell. Only
 * for a caller that knows no other save is running.
 */
export async function askCampaignWrites(
  { campaignId, instanceId, rootForceId }: IWriteSource,
  command: object,
  headers: Readonly<Record<string, string>>,
): Promise<ICampaignWriteSettlement['outcome'] | undefined> {
  const writes = commandWrites.get(command);
  if (!writes || !instanceId) return;
  const spend = [...writes.ids];
  if (writes.spent === spend.length) return 'spent';
  const outcome = await checkCampaignWrite(async (signal) => {
    const response = await fetch(
      `/api/campaigns/${encodeURIComponent(campaignId)}`,
      {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ spend, instanceId, rootForceId }),
        signal,
      },
    );
    if (!response.ok) return;
    const { outcome, spend: settled } =
      (await response.json()) as Partial<ICampaignWriteSettlement>;
    if (
      Array.isArray(settled) &&
      settled.length === spend.length &&
      spend.every((id, i) => id === settled[i]) &&
      (outcome === 'stored' || outcome === 'spent')
    )
      return outcome;
  });
  if (outcome === 'spent') writes.spent = spend.length;
  return outcome;
}

/** A failed or late read proves neither acceptance nor refusal. */
export async function checkCampaignWrite<T>(
  read: (signal: AbortSignal) => Promise<T>,
): Promise<T | undefined> {
  try {
    const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
    return await releaseOnAbort<T | undefined>(read(signal), signal, undefined);
  } catch {
    return undefined;
  }
}

interface IWriteOptions<T> extends IWriteSource {
  /** From `campaignWriteFor`; a new ID without it. */
  readonly id?: string;
  /** The digest of the request, if it is already known. */
  readonly digest?: string;
  readonly baseVersion: number;
  readonly readResponse: (
    response: Response,
    writeId: string | undefined,
  ) => Promise<T>;
  readonly unanswered: (error: unknown) => never;
}

interface IReceipt {
  readonly kind: 'receipt';
  readonly response: Response;
  readonly record: SerializedCampaign;
  readonly writeVersion: number;
}

type WriteResult<T> =
  | IReceipt
  | { readonly kind: 'answer'; readonly answer: T };

/** A slow link can lose either the HTTP answer or the body after the headers. */
const FIRST_CHECK_MS = 3000;
const CHECK_TIMEOUT_MS = 5000;
// A slow upload can legitimately take 30 seconds before the server answers.
const WRITE_TIMEOUT_MS = 60_000;

async function readReceipt(
  url: string,
  headers: Readonly<Record<string, string>>,
  source: IWriteSource,
  id: string,
  digest: string,
  writeVersion: number,
  signal: AbortSignal,
): Promise<IReceipt | 'unavailable' | null> {
  const response = await fetch(url, {
    cache: 'no-store',
    signal,
    headers: {
      ...headers,
      [CAMPAIGN_WRITE_ID_HEADER]: id,
      [CAMPAIGN_WRITE_DIGEST_HEADER]: digest,
    },
  });
  // These credentials or this reader cannot prove a write. A missing row
  // can still be a first save that has not committed yet.
  if (
    [401, 403, 422, 426].includes(response.status) ||
    (response.status === 200 && !offersCampaignChanges(response))
  )
    return 'unavailable';
  if (
    response.status !== 200 ||
    campaignWriteEvidence(response, id, writeVersion) !== 'verified'
  )
    return null;
  const record = (await response.json()) as SerializedCampaign;
  return matchesCampaignWriteSource(record, source) &&
    record.version >= writeVersion &&
    canLoadCampaignRecord(record, source.campaignId)
    ? { kind: 'receipt', response, record, writeVersion }
    : null;
}

/**
 * A proof read must not wait behind the save it can unblock. Race the full
 * PUT reader with one authorized GET at a time. Only a matching receipt can
 * win that race. A timeout leaves the existing save policy to decide retries.
 */
export async function putCampaignWithReceipt<T>(
  url: string,
  headers: Readonly<Record<string, string>>,
  json: string,
  options: IWriteOptions<T>,
): Promise<WriteResult<T>> {
  const { campaignId, instanceId, baseVersion } = options;
  const writeVersion = baseVersion + 1;
  const id = options.id ?? generateUUID();
  const put = new AbortController();
  let { digest } = options;
  // A first save has no earlier row to advertise support. For an existing
  // row wait for the source to offer proof before starting automatic reads.
  let mayCheck =
    baseVersion === 0 || campaignChangesSupported(campaignId, instanceId);
  let sent = false;
  let unavailable = false;
  let closed = false;
  let announced = baseVersion;
  let next: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout>;
  let accept!: (receipt: IReceipt) => void;
  const proof = new Promise<IReceipt>((resolve, reject) => {
    accept = resolve;
    deadline = setTimeout(
      () => reject(new TypeError('Campaign save timed out')),
      WRITE_TIMEOUT_MS,
    );
  });
  let active: Promise<IReceipt | null> | undefined;
  let cancelRead: (() => void) | undefined;

  function check(): Promise<IReceipt | null> {
    if (unavailable) return Promise.resolve(null);
    if (active) return active;
    clearTimeout(next);
    const atStart = announced;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const expired = new Promise<null>((resolve) => {
      cancelRead = () => {
        request.abort();
        resolve(null);
      };
      timer = setTimeout(cancelRead, CHECK_TIMEOUT_MS);
    });
    const read = readReceipt(
      url,
      headers,
      options,
      id,
      (digest ??= campaignWriteDigest(json)),
      writeVersion,
      request.signal,
    ).catch(() => null);
    active = Promise.race([read, expired]).then((receipt) => {
      clearTimeout(timer);
      active = undefined;
      cancelRead = undefined;
      if (closed) return null;
      if (receipt === 'unavailable') {
        unavailable = true;
        return null;
      }
      if (receipt && receipt.record.version >= announced) {
        accept(receipt);
        return receipt;
      }
      // The first read may have started before the notice's commit. A lost
      // PUT joining it must wait for that notice to be checked as well.
      if (announced > atStart) return check();
      next = setTimeout(check, CHECK_TIMEOUT_MS);
      return null;
    });
    return active;
  }

  function notice(origin: string, version: number): void {
    if (
      instanceId !== origin ||
      !Number.isSafeInteger(version) ||
      version < writeVersion
    )
      return;
    announced = Math.max(announced, version);
    void check();
  }

  function onSent(): void {
    if (sent) return;
    sent = true;
    const checks = pending.get(campaignId) ?? new Set<ReceiptCheck>();
    checks.add(notice);
    pending.set(campaignId, checks);
    if (mayCheck) next = setTimeout(check, FIRST_CHECK_MS);
  }

  async function readPut(): Promise<WriteResult<T>> {
    let response: Response | undefined;
    try {
      response = await putCampaignSave(
        url,
        { ...headers, [CAMPAIGN_WRITE_ID_HEADER]: id },
        json,
        { sent: onSent, signal: put.signal },
      );
      put.signal.throwIfAborted();
      // Even the first response from an upgraded server can stall after headers.
      if (sent && !mayCheck && response.ok && offersCampaignChanges(response)) {
        mayCheck = true;
        if (!active && next === undefined)
          next = setTimeout(check, FIRST_CHECK_MS);
      }
      const answer = await options.readResponse(
        response,
        sent ? id : undefined,
      );
      return { kind: 'answer', answer };
    } catch (error) {
      if (closed) throw error;
      if (sent && (!response || response.ok) && (active || mayCheck)) {
        const receipt = await check();
        if (receipt) return receipt;
      }
      if (!response) return options.unanswered(error);
      throw error;
    }
  }

  try {
    return await Promise.race([readPut(), proof.catch(options.unanswered)]);
  } finally {
    closed = true;
    clearTimeout(deadline!);
    clearTimeout(next);
    cancelRead?.();
    put.abort();
    const checks = pending.get(campaignId);
    checks?.delete(notice);
    if (checks?.size === 0) pending.delete(campaignId);
  }
}
