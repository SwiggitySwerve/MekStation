import { makeGameUnits } from '@/__tests__/helpers/roster';

import 'fake-indexeddb/auto';
import { makeWeapon } from '@/lib/p2p/__tests__/battleMatchLog.test-helpers';

jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));

import { IDBFactory } from 'fake-indexeddb';

import type { IAdaptedUnit } from '@/engine/types';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import * as adapter from '@/engine/adapters/CompendiumAdapter';
import {
  _resetCombatOutcomeBus,
  subscribeToCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { createPendingOutcomePublication } from '@/engine/combatOutcomeJournal';
import { GameEngine } from '@/engine/GameEngine';
import {
  InteractiveSession,
  recoverInteractiveSession,
} from '@/engine/InteractiveSession';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { MatchLogStorage, matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameSide,
  GameEventType,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { defaultD6Roller } from '@/utils/gameplay/diceTypes';
import {
  endGame,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSession';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import { logger } from '@/utils/logger';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    configurable: true,
    writable: true,
  });
}

/** Until every save that runs has reached the page. */
async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { center_torso: 31 },
    structure: { center_torso: 21 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeWeapon(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeSession(linkage?: IBattleLaunchLinkage): InteractiveSession {
  return new GameEngine({
    seed: 42,
    mapRadius: 7,
    turnLimit: 30,
    ...(linkage?.campaignId && {
      houseRules: reviewHouseRules({
        ...DEFAULT_HOUSE_RULES_DRAFT,
        revision: 1,
      }).recorded,
    }),
  }).createInteractiveSession(
    [makeAdaptedUnit('unit-player', GameSide.Player)],
    [makeAdaptedUnit('unit-opponent', GameSide.Opponent)],
    makeGameUnits(),
    linkage,
  );
}

describe('InteractiveSession outcome bus hardening', () => {
  let acknowledgementWrites: Promise<void>[];

  beforeEach(() => {
    acknowledgementWrites = [];
    const acknowledge = matchLogStorage.acknowledgeOutcomePublication;
    jest
      .spyOn(matchLogStorage, 'acknowledgeOutcomePublication')
      .mockImplementation((...args) => {
        const write = acknowledge(...args);
        acknowledgementWrites.push(write);
        return write;
      });
  });

  afterEach(async () => {
    try {
      await matchLogStorage.flushPendingWrites();
      await Promise.all(acknowledgementWrites);
    } finally {
      _resetCombatOutcomeBus();
      jest.restoreAllMocks();
    }
  });

  it('does not latch the publish guard when every outcome listener throws', async () => {
    const session = makeSession();
    const listenerError = new Error('localStorage quota exceeded');
    const loggerSpy = jest
      .spyOn(logger, 'error')
      .mockImplementation(() => undefined);
    subscribeToCombatOutcome(() => {
      throw listenerError;
    });

    expect(() => session.concede(GameSide.Player)).not.toThrow();
    await settle();

    expect(session.hasPublishedOutcome()).toBe(false);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('CombatOutcomeReady'),
      listenerError,
    );
  });

  it('does not republish a recovered historical completed session without a receipt', async () => {
    const live = makeSession();
    live.concede(GameSide.Player);
    await settle();
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const recovered = InteractiveSession.fromSession(
      live.getSession(),
      defaultD6Roller,
    );

    expect(recovered.hasPublishedOutcome()).toBe(true);
    recovered.getOutcome();
    recovered.getOutcome();
    expect(listener).not.toHaveBeenCalled();
  });

  it('prevents reentrant outcome delivery while a listener derives the result', async () => {
    const session = makeSession();
    const listener = jest.fn(() => session.getOutcome());
    subscribeToCombatOutcome(listener);
    session.concede(GameSide.Player);
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(session.hasPublishedOutcome()).toBe(true);
  });
});

describe('InteractiveSession persisted outcome publication', () => {
  beforeEach(() => {
    matchLogStorage.close();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: new IDBFactory(),
      configurable: true,
      writable: true,
    });
    jest
      .mocked(adapter.adaptUnit)
      .mockImplementation(async (_unitRef, options) =>
        makeAdaptedUnit(
          options?.side === GameSide.Opponent ? 'unit-opponent' : 'unit-player',
          options?.side ?? GameSide.Player,
        ),
      );
  });

  afterEach(async () => {
    await matchLogStorage.flushPendingWrites();
    matchLogStorage.close();
    _resetCombatOutcomeBus();
    jest.restoreAllMocks();
  });

  async function seedLiveSession(): Promise<InteractiveSession> {
    const live = makeSession();
    const session = live.getSession();
    const writes = session.events.map((event) =>
      matchLogStorage.appendEvent(session.id, event),
    );
    await matchLogStorage.flushPendingWrites();
    await Promise.all(writes);
    return live;
  }

  async function recover(
    live: InteractiveSession,
  ): Promise<InteractiveSession> {
    const hydrated = await InteractiveSession.fromMatchLog(
      live.getSession().id,
    );
    return InteractiveSession.fromSessionAsync(hydrated);
  }

  it('recovers a new pending completion, delivers once, and restores its acknowledgement on another recovery', async () => {
    const live = await seedLiveSession();
    live.concede(GameSide.Player);
    await matchLogStorage.flushPendingWrites();
    const terminal = live.getSession().events.at(-1)!;
    expect(terminal.type).toBe(GameEventType.GameEnded);
    expect(
      await matchLogStorage.getOutcomePublication(
        live.getSession().id,
        terminal.id,
      ),
    ).toEqual(expect.objectContaining({ state: 'pending' }));

    const recovered = await recover(live);
    expect(recovered.hasPublishedOutcome()).toBe(false);
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const acknowledge = jest.spyOn(
      matchLogStorage,
      'acknowledgeOutcomePublication',
    );
    recovered.getOutcome();
    recovered.getOutcome();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(recovered.hasPublishedOutcome()).toBe(true);
    expect(acknowledge).toHaveBeenCalledTimes(1);
    await acknowledge.mock.results[0].value;
    expect(
      await matchLogStorage.getOutcomePublication(
        live.getSession().id,
        terminal.id,
      ),
    ).toEqual(expect.objectContaining({ state: 'acknowledged' }));

    matchLogStorage.close();
    const again = await recover(live);
    expect(again.hasPublishedOutcome()).toBe(true);
    again.getOutcome();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('gives only the result of the tab whose battle is saved', async () => {
    const live = await seedLiveSession();
    const { id } = live.getSession();
    const left = await recover(live);
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    // This tab plays on. The other was left at the earlier turn, and gives up:
    // its very first save is the ending.
    live.advancePhase();
    await settle();
    left.concede(GameSide.Player);
    await settle();
    left.getOutcome();
    await settle();
    expect(left.isGameOver()).toBe(true);
    expect(listener).not.toHaveBeenCalled();

    // Both tabs share this page's log; reading it stands for a page of its own.
    await matchLogStorage.getEventsForMatch(id);
    live.concede(GameSide.Opponent);
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].outcome.report.winner).toBe(
      GameSide.Player,
    );
    expect(
      (await matchLogStorage.getEventsForMatch(id)).map((event) => event.id),
    ).toEqual(live.getSession().events.map((event) => event.id));
  });

  it('gives the result once its ending is saved, and also if that fails', async () => {
    const live = await seedLiveSession();
    const { id } = live.getSession();
    const stored: (string | undefined)[] = [];
    subscribeToCombatOutcome(() => stored.push(id));
    const failure = jest
      .spyOn(matchLogStorage, 'appendEvent')
      .mockRejectedValue(new Error('The disk is full'));
    live.concede(GameSide.Player);
    expect(stored).toEqual([]);
    await settle();
    failure.mockRestore();
    expect(stored).toEqual([id]);
  });

  describe('on a full disk', () => {
    const DISK_FULL = new Error('The disk is full');
    /** Only `tab` cannot save; another one of the same battle still can. */
    const fillDiskOf = (tab: InteractiveSession) => {
      const append = matchLogStorage.appendEvent;
      jest
        .spyOn(matchLogStorage, 'appendEvent')
        .mockImplementation((id, event, receipt) =>
          tab.getSession().events.includes(event)
            ? Promise.reject(DISK_FULL)
            : append(id, event, receipt),
        );
    };
    const heard = () => {
      const winners: (string | undefined)[] = [];
      subscribeToCombatOutcome(({ outcome }) =>
        winners.push(outcome.report.winner),
      );
      return winners;
    };
    beforeEach(() => {
      jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    });

    it('gives no result of a tab whose ending another tab went past', async () => {
      const live = await seedLiveSession();
      const left = await recover(live);
      const winners = heard();
      live.advancePhase();
      await settle();
      fillDiskOf(left);
      left.concede(GameSide.Player);
      left.getOutcome();
      await settle();
      expect(left.isGameOver()).toBe(true);
      expect(winners).toEqual([]);
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
    });

    it('gives no result of a tab that could not save before another went on', async () => {
      const live = await seedLiveSession();
      const left = await recover(live);
      const winners = heard();
      fillDiskOf(left);
      left.advancePhase();
      await settle();
      live.advancePhase();
      await settle();
      left.concede(GameSide.Player);
      left.getOutcome();
      await settle();
      expect(winners).toEqual([]);
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
    });

    it('gives the result of the tab that went on, though it could not save the rest', async () => {
      const live = await seedLiveSession();
      const left = await recover(live);
      const winners = heard();
      live.advancePhase();
      await settle();
      fillDiskOf(live);
      live.advancePhase();
      await settle();
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
      left.concede(GameSide.Player);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
    });

    const cannotRead = () =>
      jest
        .spyOn(matchLogStorage, 'getEventsForMatch')
        .mockRejectedValueOnce(new Error('The database is closed'));
    const pause = () => new Promise((resolve) => setTimeout(resolve, 1_100));
    const lastStored = async ({ getSession }: InteractiveSession) =>
      (await matchLogStorage.getEventsForMatch(getSession().id)).at(-1)!.id;

    it('keeps a result back while the log cannot be read, and then gives it', async () => {
      const live = await seedLiveSession();
      const winners = heard();
      fillDiskOf(live);
      live.advancePhase();
      await settle();
      cannotRead();
      live.concede(GameSide.Opponent);
      let taken: boolean | undefined;
      void live.isTaken().then((answer) => (taken = answer));
      await settle();
      expect(winners).toEqual([]);
      expect(taken).toBeUndefined();
      await pause();
      expect(winners).toEqual([GameSide.Player]);
      expect(taken).toBe(false);
    });

    it('gives no result of a tab that another went past, though it could not read that', async () => {
      const live = await seedLiveSession();
      const left = await recover(live);
      const winners = heard();
      live.advancePhase();
      await settle();
      fillDiskOf(left);
      cannotRead();
      left.concede(GameSide.Player);
      await settle();
      await pause();
      expect(winners).toEqual([]);
      expect(await left.isTaken()).toBe(true);
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
    });

    it('saves what was missing with the ending once there is room, and stops the other tab', async () => {
      const live = await seedLiveSession();
      const left = await recover(live);
      const winners = heard();
      fillDiskOf(live);
      live.advancePhase();
      await settle();
      jest.mocked(matchLogStorage.appendEvent).mockRestore();
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
      const { events, id } = live.getSession();
      expect(
        (await matchLogStorage.getEventsForMatch(id)).map((event) => event.id),
      ).toEqual(events.map((event) => event.id));
      expect(
        await matchLogStorage.getOutcomePublication(id, events.at(-1)!.id),
      ).toEqual(expect.objectContaining({ state: 'acknowledged' }));

      left.concede(GameSide.Player);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
      expect(await left.isTaken()).toBe(true);
    });

    it.each(['before', 'at'])(
      'stores an end after one failed save %s it, for every tab and a reload',
      async (when) => {
        const live = await seedLiveSession();
        const left = await recover(live);
        const winners = heard();
        jest
          .spyOn(IDBObjectStore.prototype, 'add')
          .mockImplementationOnce(() => {
            throw DISK_FULL;
          });
        if (when === 'before') left.advancePhase();
        await settle();
        left.concede(GameSide.Player);
        await settle();
        expect(winners).toEqual([GameSide.Opponent]);
        expect(await lastStored(live)).toBe(
          left.getSession().events.at(-1)!.id,
        );

        live.advancePhase();
        live.concede(GameSide.Opponent);
        await settle();
        expect(winners).toEqual([GameSide.Opponent]);
        expect(await live.isTaken()).toBe(true);
        expect((await recover(left)).isGameOver()).toBe(true);
      },
    );

    it('keeps the receipt of an end saved late until its campaign takes it', async () => {
      const live = await seedLiveSession();
      subscribeToCombatOutcome(() => {
        throw new Error('The campaign is not open');
      });
      jest.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(() => {
        throw DISK_FULL;
      });
      live.advancePhase();
      await settle();
      live.concede(GameSide.Opponent);
      await settle();
      expect(await matchLogStorage.getPendingOutcomes()).toHaveLength(1);
    });

    it.each([0, 1])(
      'gives one result, the stored one, when both tabs end at once (tab %i first)',
      async (first) => {
        const live = await seedLiveSession();
        const tabs = [live, await recover(live)];
        const winners = heard();
        jest.spyOn(matchLogStorage, 'appendEvent').mockRejectedValue(DISK_FULL);
        for (const tab of tabs) tab.advancePhase();
        await settle();
        jest.mocked(matchLogStorage.appendEvent).mockRestore();
        const order = first === 0 ? tabs : [...tabs].reverse();
        for (const tab of order)
          tab.concede(tab === live ? GameSide.Opponent : GameSide.Player);
        await settle();
        expect(winners).toHaveLength(1);
        const [won] = tabs.filter(
          (tab) => tab.getResult()?.winner === winners[0],
        );
        expect(await lastStored(live)).toBe(won.getSession().events.at(-1)!.id);
        expect(await Promise.all(order.map((tab) => tab.isTaken()))).toEqual(
          order.map((tab) => tab !== won),
        );
      },
    );

    it('gives no result when the other tab goes on just after the log was read', async () => {
      const live = await seedLiveSession();
      const left = await recover(live);
      const winners = heard();
      fillDiskOf(left);
      left.advancePhase();
      await settle();
      jest.mocked(matchLogStorage.appendEvent).mockRestore();
      const read = matchLogStorage.getEventsForMatch;
      jest
        .spyOn(matchLogStorage, 'getEventsForMatch')
        .mockImplementationOnce(async (id) => {
          const events = await read(id);
          live.advancePhase();
          await matchLogStorage.flushPendingWrites();
          return events;
        });
      left.concede(GameSide.Player);
      await settle();
      expect(winners).toEqual([]);
      expect(await left.isTaken()).toBe(true);
    });

    it('gives the result at once where nothing can be stored', async () => {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      const winners = heard();
      const live = makeSession();
      live.advancePhase();
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
    });

    it('does not bring back a battle that was deleted, and still gives its result', async () => {
      const live = await seedLiveSession();
      const winners = heard();
      fillDiskOf(live);
      live.advancePhase();
      await settle();
      jest.mocked(matchLogStorage.appendEvent).mockRestore();
      await matchLogStorage.deleteEventsForMatch(live.getSession().id);
      live.concede(GameSide.Opponent);
      await settle();
      expect(winners).toEqual([GameSide.Player]);
      expect(
        await matchLogStorage.getEventsForMatch(live.getSession().id),
      ).toEqual([]);
    });
  });

  it('gives the result of a battle whose history was replaced', async () => {
    const live = await seedLiveSession();
    live.advancePhase();
    await settle();
    jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const { setSession } = (
      live as unknown as {
        runtimeContext: { setSession(session: unknown): void };
      }
    ).runtimeContext;
    const session = live.getSession();
    setSession(
      hydrateGameSessionFromEvents(
        session.id,
        session.events.map((event) => ({ ...event, id: `new-${event.id}` })),
      ),
    );
    live.concede(GameSide.Opponent);
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('never republishes a pre-migration completed log with no publication receipt', async () => {
    const id = 'historical-outcome';
    const opening = historicalBattleOpening(
      id,
      {
        mapRadius: 7,
        turnLimit: 30,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      makeGameUnits(),
    );
    const started = startGame(
      hydrateGameSessionFromEvents(id, [opening]),
      GameSide.Player,
    );
    const historical = endGame(started, GameSide.Opponent, 'concede');
    const dbName = 'historical-outcome-v2';
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 2);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('matchEvents', {
          keyPath: ['matchId', 'sequence'],
        });
        request.result.createObjectStore('matches', { keyPath: 'matchId' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(
        ['matchEvents', 'matches'],
        'readwrite',
      );
      for (const event of historical.events)
        transaction.objectStore('matchEvents').put({
          matchId: historical.id,
          sequence: event.sequence,
          event,
          savedAt: event.timestamp,
        });
      transaction.objectStore('matches').put({
        matchId: historical.id,
        status: 'completed',
        hostPeerId: null,
        guestPeerId: null,
        lastActivity: historical.updatedAt,
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    const storage = new MatchLogStorage({ dbName });
    await storage.initialize();
    const replayedTerminal = storage.appendEvent(
      historical.id,
      historical.events.at(-1)!,
    );
    await storage.flushPendingWrites();
    await replayedTerminal;
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const recovered = await recoverInteractiveSession(historical.id, storage);
    expect(recovered.hasPublishedOutcome()).toBe(true);
    recovered.getOutcome();
    expect(listener).not.toHaveBeenCalled();
    storage.close();
  });

  it('retries a pending completion through the production cold-recovery entry point', async () => {
    const live = await seedLiveSession();
    live.concede(GameSide.Player);
    await matchLogStorage.flushPendingWrites();
    matchLogStorage.close();
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const acknowledge = jest.spyOn(
      matchLogStorage,
      'acknowledgeOutcomePublication',
    );
    const recovered = await recoverInteractiveSession(live.getSession().id);
    expect(recovered.hasPublishedOutcome()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    await acknowledge.mock.results[0].value;
    const events = recovered.getSession().events;
    const again = await recoverInteractiveSession(live.getSession().id);
    expect(again.hasPublishedOutcome()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(again.getSession().events).toEqual(events);
  });

  it('keeps a failed acknowledgement pending and retries without changing gameplay events', async () => {
    const live = await seedLiveSession();
    const failure = new Error('receipt write failed');
    const log = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const acknowledge = jest
      .spyOn(matchLogStorage, 'acknowledgeOutcomePublication')
      .mockRejectedValueOnce(failure);
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    live.concede(GameSide.Player);
    await settle();
    const events = [...live.getSession().events];
    await expect(acknowledge.mock.results[0].value).rejects.toThrow(failure);
    expect(live.hasPublishedOutcome()).toBe(false);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('Match log save failed'),
      failure,
    );
    acknowledge.mockRestore();
    const successful = jest.spyOn(
      matchLogStorage,
      'acknowledgeOutcomePublication',
    );
    live.getOutcome();
    await successful.mock.results[0].value;
    expect(live.hasPublishedOutcome()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(live.getSession().events).toEqual(events);
  });

  it('acknowledges the same injected storage that supplied the recovered pending receipt', async () => {
    const live = makeSession();
    live.concede(GameSide.Player);
    await settle();
    const session = live.getSession();
    const storage = new MatchLogStorage({
      dbName: 'injected-publication-backend',
      scheduleFrame: () => undefined,
    });
    const writes = session.events.map((event) =>
      storage.appendEvent(
        session.id,
        event,
        event.type === GameEventType.GameEnded
          ? createPendingOutcomePublication(session.id, event)
          : undefined,
      ),
    );
    await storage.flushPendingWrites();
    await Promise.all(writes);
    const acknowledge = jest.spyOn(storage, 'acknowledgeOutcomePublication');
    const defaultAcknowledge = jest.spyOn(
      matchLogStorage,
      'acknowledgeOutcomePublication',
    );
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const recovered = await recoverInteractiveSession(session.id, storage);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(recovered.hasPublishedOutcome()).toBe(true);
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(defaultAcknowledge).not.toHaveBeenCalled();
    await acknowledge.mock.results[0].value;
    expect(
      await storage.getOutcomePublication(
        session.id,
        session.events.at(-1)!.id,
      ),
    ).toEqual(expect.objectContaining({ state: 'acknowledged' }));
    storage.close();
  });

  it('never lets a scratch completion publish or persist a receipt for the live session', async () => {
    const live = await seedLiveSession();
    const append = jest.spyOn(matchLogStorage, 'appendEvent');
    const acknowledge = jest.spyOn(
      matchLogStorage,
      'acknowledgeOutcomePublication',
    );
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const scratch = InteractiveSession.fromHydratedSession(live.getSession(), {
      random: new SeededRandom(42),
      suppressOutcomePublication: true,
    });
    scratch.concede(GameSide.Player);
    expect(scratch.isGameOver()).toBe(true);
    expect(scratch.hasPublishedOutcome()).toBe(true);
    expect(live.isGameOver()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
    expect(acknowledge).not.toHaveBeenCalled();
  });

  it('stores a battle fought in one go as owed to its campaign, and shows it without publishing', async () => {
    const live = makeSession({ campaignId: 'campaign-a', contractId: 'war' });
    live.concede(GameSide.Player);
    await matchLogStorage.flushPendingWrites();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: new IDBFactory(),
      configurable: true,
      writable: true,
    });
    matchLogStorage.close();
    const session = live.getSession();
    const launch = { campaignId: 'campaign-a' };
    await persistInteractiveLaunchRecoveryLog(
      session,
      matchLogStorage,
      undefined,
      undefined,
      launch,
    );
    // A later write, such as the end of the match, keeps the launch record.
    await matchLogStorage.markMatchCompleted(session.id);
    expect(await matchLogStorage.getMatchMetadata(session.id)).toMatchObject({
      status: 'completed',
      campaignLaunch: launch,
    });
    const waiting = await matchLogStorage.getPendingOutcomes();
    expect(waiting).toEqual([
      expect.objectContaining({
        matchId: session.id,
        terminalEventId: session.events.at(-1)!.id,
        state: 'pending',
      }),
    ]);

    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const recovered = await recoverInteractiveSession(session.id);
    recovered.getOutcome();
    expect(recovered.isGameOver()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    expect(await matchLogStorage.getPendingOutcomes()).toEqual(waiting);

    await matchLogStorage.acknowledgeOutcomePublication(
      session.id,
      session.events.at(-1)!.id,
    );
    expect(await matchLogStorage.getPendingOutcomes()).toEqual([]);
  });

  it('stores the unit list of a battle to play, and leaves its result to the battle', async () => {
    const live = makeSession({ campaignId: 'campaign-a', contractId: 'war' });
    const session = live.getSession();
    const launch = {
      campaignId: 'campaign-a',
      manifest: { units: {}, complete: true, recordedOn: '3025-01-01' },
    };
    await persistInteractiveLaunchRecoveryLog(
      session,
      matchLogStorage,
      undefined,
      undefined,
      launch,
    );
    expect(await matchLogStorage.getPendingOutcomes()).toEqual([]);

    const recovered = await recoverInteractiveSession(session.id);
    recovered.concede(GameSide.Player);
    await matchLogStorage.flushPendingWrites();
    const stored = await matchLogStorage.getMatchMetadata(session.id);
    expect(stored).toMatchObject({ playedLaunch: launch });
    // With it, the result would be the campaign's to fetch.
    expect(stored).not.toHaveProperty('campaignLaunch');
  });

  it('does not publish replicated completed history that never owned outcome publication', async () => {
    const live = makeSession();
    live.concede(GameSide.Player);
    await settle();
    const session = live.getSession();
    const storage = new MatchLogStorage({
      dbName: 'replicated-completion',
      scheduleFrame: () => undefined,
    });
    const writes = session.events.map((event) =>
      storage.appendEvent(session.id, event),
    );
    await storage.flushPendingWrites();
    await Promise.all(writes);
    const listener = jest.fn();
    subscribeToCombatOutcome(listener);
    const recovered = await recoverInteractiveSession(session.id, storage);
    expect(recovered.hasPublishedOutcome()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    storage.close();
  });
});
