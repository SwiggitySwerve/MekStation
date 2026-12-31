/**
 * Puts a write of a campaign and the opening of its host, or the last order of
 * one that was let go of, in a chosen order, for the suites that prove neither
 * misses the other.
 */
import { setImmediate as microtasksDone } from 'node:timers/promises';

import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { intentOf } from './campaignJournalEffectsFixture';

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

/**
 * `write` arrives after a host was let go of while on its next day, and before
 * that day is in the log. `early`: the write was answered before the day was
 * stored. `finished`: the host could still store its day.
 */
export async function whileHostFinishes<T>(
  campaignId: string,
  write: () => Promise<T>,
): Promise<{ early: boolean; finished: boolean; answer: T }> {
  const { host, matchId } = await openHost(campaignId);
  const held = holdNext(SQLiteEventJournal.prototype, 'appendWithExtension');
  const lastDay = host
    .applyHostIntent(intentOf(campaignId, 'last-day', 'AdvanceDay', {}))
    .then(
      ({ ok }) => ok,
      () => false,
    );
  await held.reached;
  getCampaignHostRegistry().dispose(matchId);
  const writing = write();
  // With the journal held, a route can drain its promise chain but cannot
  // answer. No wall-clock delay is needed to give it that opportunity.
  const early = await Promise.race([
    writing.then(() => true),
    microtasksDone().then(() => false),
  ]).finally(held.release);
  const [answer, finished] = await Promise.all([writing, lastDay]);
  return { early, finished, answer };
}

/** What `whileHostFinishes` finds when the write waited for the host. */
export const WAITED = { early: false, finished: true };

/** Keep a repairable save before making the current campaign unreadable. */
export async function backUpThenDamage(campaignId: string, madeAt: string) {
  const db = getSQLiteService().getDatabase();
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') throw Error(stored.kind);
  const { writeCampaignBackup } =
    await import('@/lib/campaign/authority/campaignBackupFiles');
  const { campaignSaveNow } =
    await import('@/services/campaignPersistence/CampaignBattleSaves');
  writeCampaignBackup(db, {
    ...campaignSaveNow(db, campaignId)!,
    madeAt,
  });
  db.prepare("update campaigns set payload='{' where id=?").run(campaignId);
  return { source: 'backup', version: stored.record.version };
}

/** The campaign record survives, but the log its marker names is incomplete. */
export function removeCampaignHistory(campaignId: string) {
  const db = getSQLiteService().getDatabase();
  db.pragma('foreign_keys = OFF');
  db.exec('DROP TRIGGER event_journal_events_no_delete');
  db.prepare('DELETE FROM event_journal_events WHERE stream_id = ?').run(
    campaignId,
  );
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  return { source: 'record', version: stored.record.version };
}
