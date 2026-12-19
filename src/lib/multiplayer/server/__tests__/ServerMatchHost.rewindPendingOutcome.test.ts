/**
 * Concede can commit before journal mirroring succeeds. A GM rewind below
 * that head must archive the outcome with the discarded events. Otherwise
 * a restart publishes the old result and the one-row-per-match outbox blocks
 * the replacement battle's terminal command. Uses both SQLite databases,
 * a real host and the in-process outcome bus.
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/specs/gm-combat-interventions/spec.md
 */

import {
  type ICombatOutcomeReadyEvent,
  subscribeToCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { CombatEndReason } from '@/types/combat/CombatOutcome';
import { GameEventType, GameSide } from '@/types/gameplay';

import type { DurableMatchStore } from '../DurableMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';
import type { IDuelContext } from './recoveryDuel.test-helpers';

import { recoverActiveMatches } from '../MatchRecovery';
import {
  agreeing,
  counts,
  DUEL_GM_CONNECTION,
  issueLostOrder,
  withDuel,
} from './recoveryDuel.test-helpers';
import {
  installWarmReconnectEnvironment,
  untilHostIdle,
} from './warmReconnectEnvironment.test-helpers';
import {
  commitRewind,
  WARM_RECONNECT_AT,
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import { journalRevision } from './warmReconnectStorage.test-helpers';

const MATCH_ID = WARM_RECONNECT_MATCH_ID;
const GM = WARM_RECONNECT_GM;
const GUEST = WARM_RECONNECT_GUEST;
const GM_CONNECTION = DUEL_GM_CONNECTION;

installWarmReconnectEnvironment();

jest.setTimeout(60000);

const gmOrder = (
  intentId: string,
  intent:
    | { readonly kind: 'AdvancePhase' }
    | {
        readonly kind: 'Concede';
        readonly side: 'player';
      },
) =>
  ({
    kind: 'Intent',
    matchId: MATCH_ID,
    playerId: GM,
    ts: WARM_RECONNECT_AT,
    intentId,
    intent,
  }) as const;

const errorsIn = (frames: readonly { readonly kind: string }[]) =>
  frames.filter((frame) => frame.kind === 'Error');

const endedIn = (events: readonly { readonly type: string }[]) =>
  events.filter((event) => event.type === GameEventType.GameEnded);

/** Collect every outcome the in-process campaign bus receives. */
function listenForOutcomes() {
  const published: ICombatOutcomeReadyEvent[] = [];
  const stop = subscribeToCombatOutcome((event) => published.push(event));
  return { published, stop };
}

interface IStagedOutcome {
  /** Store length before the guest's Concede; also host and journal head. */
  readonly mirroredHead: number;
  readonly outcome: ICombatOutcomeReadyEvent['outcome'];
  readonly intentId: string;
}

/**
 * The guest concedes while the journal mirror is down. Returns the staged,
 * unpublished outcome once the outage ends, with the host still unhealed.
 */
async function stageOutcomeDuringOutage(
  { files, host, openGuest }: IDuelContext,
  published: readonly ICombatOutcomeReadyEvent[],
  { dropGuest }: { readonly dropGuest: boolean },
): Promise<
  IStagedOutcome & {
    readonly guest: Awaited<ReturnType<IDuelContext['openGuest']>>;
  }
> {
  const store = files.store();
  const guest = await openGuest();
  const mirroredHead = (await store.getEvents(MATCH_ID)).length;
  expect(await counts(store, host)).toEqual(agreeing(mirroredHead));
  expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();

  const concede = issueLostOrder(guest, 'Concede');
  const offline = jest
    .spyOn(store, 'isCapabilityDbAvailable')
    .mockReturnValue(false);
  try {
    const reply = await host.handleIntent(
      concede,
      guest.latest().connectionKey,
      GUEST,
    );
    expect(reply).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'STORE_FAILURE',
        intentId: concede.intentId,
        recoveryAction: 'retry-committed-order',
      }),
    ]);
  } finally {
    offline.mockRestore();
  }
  if (dropGuest) guest.drop();

  // Durably staged: the store committed GameEnded, the receipt and the row.
  const stored = await store.getEvents(MATCH_ID);
  expect(stored.length).toBeGreaterThan(mirroredHead);
  expect(endedIn(stored.slice(mirroredHead))).toHaveLength(1);
  expect(
    await store.getCommandReceipt(MATCH_ID, concede.intentId),
  ).not.toBeNull();
  const row = await store.getCombatOutcomeOutbox(MATCH_ID);
  expect(row).toMatchObject({ outcomeId: MATCH_ID, publishedAt: null });
  expect(row!.outcome.endReason).toBe(CombatEndReason.Concede);
  expect(row!.outcome.report.winner).toBe(GameSide.Player);
  // Unmirrored and unapplied: host and journal still at the old head.
  expect(host.getSessionForTests().events).toHaveLength(mirroredHead);
  expect(journalRevision(MATCH_ID)).toBe(mirroredHead);
  expect(endedIn(host.getSessionForTests().events)).toEqual([]);
  expect((await store.getMatchMeta(MATCH_ID)).status).toBe('active');
  expect(published).toEqual([]);
  return {
    mirroredHead,
    outcome: row!.outcome,
    intentId: concede.intentId,
    guest,
  };
}

/** Rewind below the mirrored head and check the old tail left the live log. */
async function rewindBelowStagedOutcome(
  store: DurableMatchStore,
  host: ServerMatchHost,
  targetRevision: number,
  staged: IStagedOutcome,
): Promise<void> {
  expect(targetRevision).toBeLessThan(staged.mirroredHead);
  await commitRewind(store, host, targetRevision);
  expect(await counts(store, host)).toEqual(agreeing(targetRevision));
  expect(endedIn(await store.getEvents(MATCH_ID))).toEqual([]);
  expect(await store.getCommandReceipt(MATCH_ID, staged.intentId)).toBeNull();
  expect((await store.getMatchMeta(MATCH_ID)).status).toBe('active');
}

describe('ServerMatchHost terminal outcome staged during a journal outage', () => {
  it('control: without a rewind, healing the staged Concede publishes that outcome once', async () => {
    const { published, stop } = listenForOutcomes();
    try {
      await withDuel(async (ctx) => {
        const store = ctx.files.store();
        const staged = await stageOutcomeDuringOutage(ctx, published, {
          dropGuest: false,
        });
        const stored = await store.getEvents(MATCH_ID);
        const retry = await ctx.host.handleIntent(
          staged.guest.sentIntents()[0],
          staged.guest.latest().connectionKey,
          GUEST,
        );
        expect(errorsIn(retry)).toEqual([]);
        expect(await counts(store, ctx.host)).toEqual(agreeing(stored.length));
        expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');
        expect(published).toEqual([
          { matchId: MATCH_ID, outcome: staged.outcome },
        ]);
        expect(
          (await store.getCombatOutcomeOutbox(MATCH_ID))?.publishedAt,
        ).not.toBeNull();
      });
    } finally {
      stop();
    }
  });

  it('control: a replacement branch with no staged outcome commits and publishes its own Concede', async () => {
    const { published, stop } = listenForOutcomes();
    try {
      await withDuel(async ({ files, host, targetRevision }) => {
        const store = files.store();
        await commitRewind(store, host, targetRevision);
        expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
        const reply = await host.handleIntent(
          gmOrder('fresh-concede', { kind: 'Concede', side: 'player' }),
          GM_CONNECTION,
          GM,
        );
        expect(errorsIn(reply)).toEqual([]);
        const stored = await store.getEvents(MATCH_ID);
        expect(endedIn(stored.slice(targetRevision))).toHaveLength(1);
        expect(await counts(store, host)).toEqual(agreeing(stored.length));
        expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');
        expect(published).toHaveLength(1);
        expect(published[0].outcome.report.winner).toBe(GameSide.Opponent);
      });
    } finally {
      stop();
    }
  });

  it('a rewind below the mirrored head leaves no stale outcome in the live slot', async () => {
    const { published, stop } = listenForOutcomes();
    try {
      await withDuel(async (ctx) => {
        const store = ctx.files.store();
        const staged = await stageOutcomeDuringOutage(ctx, published, {
          dropGuest: true,
        });
        await rewindBelowStagedOutcome(
          store,
          ctx.host,
          ctx.targetRevision,
          staged,
        );
        expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
        expect(published).toEqual([]);
      });
    } finally {
      stop();
    }
  });

  it.each(['next committed order', 'restart recovery'] as const)(
    'never publishes the superseded outcome on the %s',
    async (trigger) => {
      const { published, stop } = listenForOutcomes();
      try {
        await withDuel(async (ctx) => {
          const store = ctx.files.store();
          const staged = await stageOutcomeDuringOutage(ctx, published, {
            dropGuest: true,
          });
          await rewindBelowStagedOutcome(
            store,
            ctx.host,
            ctx.targetRevision,
            staged,
          );
          let liveStore = store;
          if (trigger === 'next committed order') {
            await staged.guest.resume();
            expect(staged.guest.client.lifecycle().pendingIntentCount).toBe(0);
            const reply = await ctx.host.handleIntent(
              gmOrder('replacement-advance', { kind: 'AdvancePhase' }),
              GM_CONNECTION,
              GM,
            );
            expect(errorsIn(reply)).toEqual([]);
            const stored = await store.getEvents(MATCH_ID);
            expect(stored.length).toBeGreaterThan(ctx.targetRevision);
            expect(endedIn(stored)).toEqual([]);
            expect(await counts(store, ctx.host)).toEqual(
              agreeing(stored.length),
            );
          } else {
            await untilHostIdle(ctx.host);
            liveStore = ctx.files.reopen();
            const recovered = await recoverActiveMatches(liveStore);
            expect(recovered.failed).toEqual([]);
            const next = recovered.hosts.get(MATCH_ID);
            if (!next) throw new Error('Recovery built no host');
            expect(await counts(liveStore, next)).toEqual(
              agreeing(ctx.targetRevision),
            );
          }
          expect(published).toEqual([]);
          expect(
            (await liveStore.getCombatOutcomeOutbox(MATCH_ID))?.publishedAt ??
              null,
          ).toBeNull();
          expect((await liveStore.getMatchMeta(MATCH_ID)).status).toBe(
            'active',
          );
        });
      } finally {
        stop();
      }
    },
  );

  it('lets the replacement branch commit and publish its own terminal result', async () => {
    const { published, stop } = listenForOutcomes();
    try {
      await withDuel(async (ctx) => {
        const store = ctx.files.store();
        const staged = await stageOutcomeDuringOutage(ctx, published, {
          dropGuest: true,
        });
        await rewindBelowStagedOutcome(
          store,
          ctx.host,
          ctx.targetRevision,
          staged,
        );
        await staged.guest.resume();
        expect(staged.guest.client.lifecycle().pendingIntentCount).toBe(0);
        const fresh = gmOrder('replacement-concede', {
          kind: 'Concede',
          side: 'player',
        });
        const reply = await ctx.host.handleIntent(fresh, GM_CONNECTION, GM);
        expect(errorsIn(reply)).toEqual([]);
        const stored = await store.getEvents(MATCH_ID);
        expect(endedIn(stored.slice(ctx.targetRevision))).toHaveLength(1);
        expect(await counts(store, ctx.host)).toEqual(agreeing(stored.length));
        expect(
          await store.getCommandReceipt(MATCH_ID, fresh.intentId),
        ).not.toBeNull();
        expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');

        const row = await store.getCombatOutcomeOutbox(MATCH_ID);
        expect(row?.publishedAt).not.toBeNull();
        expect(row?.outcome.endReason).toBe(CombatEndReason.Concede);
        expect(row?.outcome.report.winner).toBe(GameSide.Opponent);
        expect(row?.outcome).not.toEqual(staged.outcome);
        expect(published).toEqual([
          { matchId: MATCH_ID, outcome: row!.outcome },
        ]);
      });
    } finally {
      stop();
    }
  });
});
