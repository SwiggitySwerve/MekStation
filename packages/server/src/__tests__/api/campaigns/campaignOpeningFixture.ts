/**
 * Puts a write of a campaign and the opening of its host in a chosen order,
 * for the suites that prove neither misses the other.
 */
import { setImmediate as microtasksDone } from 'node:timers/promises';

import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

/** A gate: `open` lets everything behind `opened` go on. */
export function gate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open: () => open() };
}

/** Stops the next call of `method` before its work until it is released. */
function holdNext(owner: object, method: string) {
  const real = Reflect.get(owner, method) as (
    ...input: unknown[]
  ) => Promise<unknown>;
  const reached = gate();
  const released = gate();
  const spy = jest.spyOn(owner as never, method as never) as jest.SpyInstance;
  spy.mockImplementationOnce(async function (
    this: unknown,
    ...input: unknown[]
  ) {
    reached.open();
    await released.opened;
    return real.apply(this, input);
  });
  return { reached: reached.opened, release: released.open };
}

/** Resolves when the next turn of a campaign is asked for. */
export function nextTurnAsked(): Promise<void> {
  const registry = getCampaignHostRegistry();
  const real = registry.inTurn;
  const asked = gate();
  jest.spyOn(registry, 'inTurn').mockImplementationOnce((...input) => {
    asked.open();
    return real(...(input as Parameters<typeof real>)) as never;
  });
  return asked.opened;
}

/** Opens a host on the campaign as it is stored now. */
export function openHost(
  campaignId: string,
  hostPlayerId = 'gm',
): Promise<ICampaignHostRegistryEntry> {
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  return getCampaignHostRegistry().register(`match-${campaignId}`, {
    campaignId,
    hostPlayerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(stored.record),
  });
}

/** `write` arrives after a host has read the log and before it is found. */
export async function whileHostOpens<T>(
  campaignId: string,
  write: () => Promise<T>,
  hostPlayerId?: string,
): Promise<{ entry: ICampaignHostRegistryEntry; answer: T }> {
  const held = holdNext(CampaignEventLog.prototype, 'getCampaignEvents');
  const opening = openHost(campaignId, hostPlayerId);
  await held.reached;
  const asked = nextTurnAsked();
  const writing = write();
  await Promise.race([asked, writing]);
  held.release();
  const [entry, answer] = await Promise.all([opening, writing]);
  return { entry, answer };
}

/** A host opens after `write` has reached the log and before it is in it. */
export async function hostOpensDuring<T>(
  campaignId: string,
  write: () => Promise<T>,
  hostPlayerId?: string,
): Promise<{ entry: ICampaignHostRegistryEntry; answer: T }> {
  const held = holdNext(
    SQLiteEventJournal.prototype,
    'appendPreparedWithExtension',
  );
  const writing = write();
  await held.reached;
  const opening = openHost(campaignId, hostPlayerId);
  // Opening waits for nothing but microtasks, unless it waits for its turn.
  await microtasksDone();
  held.release();
  const [entry, answer] = await Promise.all([opening, writing]);
  return { entry, answer };
}
