/**
 * The saved order a battle has not taken over yet: the rule by itself, and the
 * step in which a live battle takes the order over.
 */
import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type { IIntent } from '@/types/multiplayer/Protocol';

import type { IServerMatchHostIntentContext } from '../ServerMatchHostIntent';

import { HeldOrder } from '../ServerMatchHostHeldOrder';
import { adoptCommittedBatch } from '../ServerMatchHostJournalApply';
import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';

describe('one held order', () => {
  it('is held again by a further failure and released by itself', () => {
    const order = new HeldOrder();
    order.hold('first');
    order.hold('first');
    expect(order.commandId).toBe('first');
    order.release('first');
    expect(order.commandId).toBeUndefined();
  });

  it('takes an order that was never held back', () => {
    const order = new HeldOrder();
    order.release('first');
    order.hold('second');
    expect(order.commandId).toBe('second');
  });

  it.each(['hold', 'release'] as const)(
    'refuses to %s another order, and keeps the one it has',
    (event) => {
      const order = new HeldOrder();
      order.hold('first');
      expect(() => order[event]('second')).toThrow(
        `HeldOrder: ${event} of another order while one is held`,
      );
      expect(order.commandId).toBe('first');
    },
  );

  it('is dropped with the branch it belongs to', () => {
    const order = new HeldOrder();
    order.hold('first');
    order.leaveBranch();
    order.hold('second');
    expect(order.commandId).toBe('second');
  });
});

describe('a live battle with a held order', () => {
  let battle: CrewBattle;

  beforeEach(async () => {
    battle = await CrewBattle.open();
  });

  afterEach(async () => {
    await battle.dispose();
    jest.restoreAllMocks();
  });

  const context = (): IServerMatchHostIntentContext => {
    const { unitControl } = battle.host as unknown as {
      unitControl: {
        host: { context: () => IServerMatchHostIntentContext };
      };
    };
    return unitControl.host.context();
  };

  /** Saves an order while the journal is out of reach. */
  async function holdBack(
    intent: IIntent['intent'] = { kind: 'AdvancePhase' },
    player = 'host',
  ): Promise<IMatchCommandReceipt> {
    const offline = jest
      .spyOn(battle.store, 'isCapabilityDbAvailable')
      .mockReturnValue(false);
    await battle.order(player, intent, { intentId: 'held-order' });
    offline.mockRestore();
    const receipt = await battle.store.getCommandReceipt(
      CREW_MATCH,
      'held-order',
    );
    if (!receipt?.expectedPostStateDigest) throw new Error('nothing was saved');
    expect(context().journalAuthority?.pendingCommandId).toBe('held-order');
    return receipt;
  }

  /** The step both a new order and a resumed one end with. */
  async function takeOver(receipt: IMatchCommandReceipt): Promise<unknown> {
    const ctx = context();
    return adoptCommittedBatch(
      ctx,
      ctx.journalAuthority!,
      {},
      {
        receipt,
        events: await battle.store.getEvents(
          CREW_MATCH,
          receipt.firstRevision,
          receipt.lastRevision,
        ),
        expectedDigest: receipt.expectedPostStateDigest!,
      },
    );
  }

  it('takes over the held order and then holds nothing', async () => {
    const receipt = await holdBack();
    expect(await takeOver(receipt)).toBeNull();
    expect(context().journalAuthority?.pendingCommandId).toBeUndefined();
    expect(battle.host.getSessionForTests().events).toHaveLength(
      receipt.lastRevision + 1,
    );
  });

  it('refuses to take over another order and still sends the held one', async () => {
    const receipt = await holdBack();
    const before = battle.host.getSessionForTests();
    await expect(
      takeOver({ ...receipt, commandId: 'another-order' }),
    ).rejects.toThrow('HeldOrder: release of another order while one is held');
    expect(battle.host.getSessionForTests()).toBe(before);
    expect(context().journalAuthority?.pendingCommandId).toBe('held-order');

    expect(
      refusals(
        await battle.order(
          'host',
          { kind: 'AdvancePhase' },
          { intentId: 'held-order' },
        ),
      ),
    ).toEqual([]);
    expect(battle.host.getSessionForTests().events).toEqual(
      await battle.store.getEvents(CREW_MATCH),
    );
  });

  it('drops the held order when the GM rewinds, and plays on', async () => {
    await battle.nextPhase('host');
    const unitId = battle.activeUnitId!;
    await holdBack({ kind: 'Pass', unitId }, battle.commander(unitId));
    await battle.rewindTo(1);
    expect(context().journalAuthority?.pendingCommandId).toBeUndefined();
    expect(
      refusals(await battle.order('host', { kind: 'AdvancePhase' })),
    ).toEqual([]);
    expect(battle.host.getSessionForTests().events).toEqual(
      await battle.store.getEvents(CREW_MATCH),
    );
  });
});
