/**
 * An HTTP command while a host of its campaign opens or is replaced. A host
 * reads the log before anybody can find it in the registry, so what is
 * written past it in between would be missing from its state, and its next
 * order would undo it. Real SQLite on a temp file, the live command route and
 * the shared registry.
 */

import { setTimeout as pause } from 'node:timers/promises';

import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  createJournalNative,
  eventTypes,
  intentOf,
  postCommand,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { type IHolder, mintHolder, repairsSpend } from './campaignRouteFixture';

const ID = 'campaign-command-opening';

let gm: IHolder;
let guest: IHolder;

/** The stored campaign with both seats bound and nobody hosting it yet. */
async function stored(id = ID) {
  const { record } = await createJournalNative(id);
  const matchId = `match-${id}`;
  for (const [participantId, seat] of [
    [gm.playerId, 'gm'],
    [guest.playerId, 'player'],
  ] as const)
    bindCampaignSessionParticipant({
      campaignId: id,
      sessionId: matchId,
      participantId,
      seat,
      boundAt: '2026-12-31T00:00:00.000Z',
    });
  const { balance } = await replayed(id);
  const spend = repairsSpend(id);
  return {
    matchId,
    balance,
    spend,
    register: (arbitrationMode: GmArbitrationMode = 'auto-approve') =>
      getCampaignHostRegistry().register(matchId, {
        campaignId: id,
        hostPlayerId: gm.playerId,
        roomCode: 'ABC234',
        state: authoritativeStateFromSerializedCampaign(record),
        arbitrationMode,
      }),
    pay: (commandId: string, amount: number, caller = gm) =>
      postCommand(
        id,
        { intent: spend(amount, commandId), commandId },
        caller.wire,
      ),
  };
}

/**
 * Stops the next call of `method` until it is released; it then does its own
 * work, or fails with `failure`.
 */
function holdNext<K extends string>(
  owner: Record<K, (...input: never[]) => Promise<unknown>>,
  method: K,
  failure?: Error,
) {
  const real = owner[method];
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let arrive = (): void => undefined;
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  const spy = jest.spyOn(owner as never, method as never) as jest.SpyInstance;
  spy.mockImplementationOnce(async function (this: unknown, ...input) {
    arrive();
    await released;
    if (failure) throw failure;
    return real.apply(this, input as never[]);
  });
  return { reached, release: () => release() };
}

/** A host that has read the log and is not in the registry yet. */
const holdOpening = (failure?: Error) =>
  holdNext(CampaignEventLog.prototype as never, 'getCampaignEvents', failure);
/** A command that has decided everything and is about to write. */
const holdWrite = () =>
  holdNext(SQLiteEventJournal.prototype as never, 'appendWithExtension');

/** Time for work that nothing holds up to finish. */
const settle = () => pause(30);

const openTurns = (): number =>
  (Reflect.get(getCampaignHostRegistry(), 'turns') as Map<string, unknown>)
    .size;

describe('an HTTP command while a host of the campaign opens', () => {
  useTempCampaignDatabase('commands-opening-');

  beforeEach(async () => {
    gm = await mintHolder('opening-gm');
    guest = await mintHolder('opening-guest');
  });
  afterEach(() => _resetCampaignHostRegistry());

  it('waits for the host that is opening and goes through it', async () => {
    const { register, pay, spend, balance } = await stored();
    const held = holdOpening();
    const opening = register();
    await held.reached;
    const paying = pay('cmd', 1_000);
    await settle();
    held.release();
    const [entry, answer] = await Promise.all([opening, paying]);

    expect(answer).toMatchObject({ status: 200, json: { kind: 'committed' } });
    expect(entry.host.getState().balance).toBe(balance - 1_000);
    // The next order builds on it instead of paying the money back.
    expect((await entry.host.applyHostIntent(spend(1, 'own'))).ok).toBe(true);
    expect((await replayed(ID)).balance).toBe(balance - 1_001);
    expect(storedRow(ID).balance).toBe(balance - 1_001);
  });

  it('is in the state of a host that opens while it is written', async () => {
    const { register, pay, balance } = await stored();
    const held = holdWrite();
    const paying = pay('cmd', 1_000);
    await held.reached;
    const opening = register();
    await settle();
    held.release();
    const [entry, answer] = await Promise.all([opening, paying]);

    expect(answer.status).toBe(200);
    expect(entry.host.getState().balance).toBe(balance - 1_000);
  });

  it('waits for a host that itself waited for another command', async () => {
    const { register, pay, balance } = await stored();
    const writing = holdWrite();
    const first = pay('first', 1_000);
    await writing.reached;
    const reading = holdOpening();
    const opening = register();
    writing.release();
    await reading.reached;
    const second = pay('second', 100);
    await settle();
    reading.release();
    const [entry] = await Promise.all([opening, first, second]);

    expect(entry.host.getState().balance).toBe(balance - 1_100);
    expect((await replayed(ID)).balance).toBe(balance - 1_100);
  });

  it('is in the state of the host that replaces its own', async () => {
    const { register, pay, matchId, balance } = await stored();
    const old = await register();
    const frozen = old.host.getState();
    const held = holdWrite();
    const paying = pay('cmd', 1_000);
    await held.reached;
    getCampaignHostRegistry().dispose(matchId);
    const opening = register();
    await settle();
    held.release();
    const [next, answer] = await Promise.all([opening, paying]);

    expect(answer.status).toBe(200);
    expect(next.host.getState().balance).toBe(balance - 1_000);
    expect(old.host.getState()).toBe(frozen);
  });

  it('meets the rules of the session that opened while it waited', async () => {
    const { register, pay } = await stored();
    const events = eventTypes(ID);
    const held = holdOpening();
    const opening = register('host-review');
    await held.reached;
    const paying = pay('cmd', 1, guest);
    await settle();
    held.release();
    await opening;

    expect(await paying).toEqual({
      status: 409,
      json: { kind: 'blocked', reason: 'gm-review-required' },
    });
    expect(eventTypes(ID)).toEqual(events);
  });

  it('refuses a seat revoked while it waited, with no host about', async () => {
    const { pay, matchId } = await stored();
    const held = holdWrite();
    const first = pay('first', 1);
    await held.reached;
    const events = eventTypes(ID).length;
    const second = pay('second', 1, guest);
    await settle();
    revokeCampaignSessionParticipant({
      campaignId: ID,
      sessionId: matchId,
      participantId: guest.playerId,
      revokedAt: '2026-12-31T01:00:00.000Z',
    });
    held.release();

    expect((await first).status).toBe(200);
    expect((await second).status).toBe(403);
    expect(eventTypes(ID)).toHaveLength(events + 1);
  });

  it('opens one host for a session registered twice at once', async () => {
    const { register } = await stored();
    const [first, second] = await Promise.all([register(), register()]);
    expect(second).toBe(first);
  });

  it('holds up no other campaign', async () => {
    const { register } = await stored();
    const other = await stored(`${ID}-other`);
    const held = holdOpening();
    const opening = register();
    await held.reached;
    expect((await other.pay('cmd', 1)).status).toBe(200);
    held.release();
    await opening;
  });

  it('goes on after a host that failed to open, and keeps nothing', async () => {
    const { register, pay } = await stored();
    const held = holdOpening(new Error('log down'));
    const opening = register();
    await held.reached;
    const paying = pay('cmd', 1);
    await settle();
    held.release();
    await expect(opening).rejects.toThrow('log down');
    expect((await paying).status).toBe(200);
    expect(openTurns()).toBe(0);

    const answers = await Promise.all([
      pay('a', 1),
      register(),
      pay('b', 1),
      pay('c', 1),
    ]);
    expect(answers).toHaveLength(4);
    expect(openTurns()).toBe(0);
  });

  it('answers the slower copy of a day that is done as a duplicate', async () => {
    const { register } = await stored();
    const { syncSession, host } = await register();
    const head = (await host.getEventLog().nextSequence()) - 1;
    // A player who has everything so far and is not connected.
    syncSession.retainHydratedParticipant(guest.playerId, head);
    const held = holdNext(syncSession as never, 'evaluateProgression');
    const post = () =>
      postCommand(
        ID,
        { intent: intentOf(ID, 'day', 'AdvanceDay', {}), commandId: 'day' },
        gm.wire,
      );
    const slower = post();
    await held.reached;
    expect((await post()).json.kind).toBe('committed');
    held.release();

    expect(await slower).toMatchObject({
      status: 200,
      json: { kind: 'duplicate' },
    });
    expect(host.getState().day).toBe((await replayed(ID)).day);
    expect(eventTypes(ID)).toHaveLength(head + 2);
  });
});
