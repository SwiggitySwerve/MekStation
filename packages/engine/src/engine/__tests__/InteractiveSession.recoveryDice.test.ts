/**
 * A recovered session with no persisted seed (an old save) still loads and
 * finishes a turn (C-1c PR 0; Root ruling 2026-11-10).
 *
 * The PSR drain throws when a session has no roller, so
 * `fromSessionAsync` hands a seedless save the explicitly named legacy
 * unseeded roller. It rolls as `main` did for these saves (the ambient
 * `Math.random` d6) - never a fixed seed, which would give every old save
 * the same dice on every load. OPEN (D-8): resume design (b) assigns a
 * fresh persisted seed at recovery instead.
 *
 * The old save is a producer 2 log written through the shared historical
 * owner and read back by the hydration reader. A current local battle comes
 * from `GameEngine`, whose recorder stamps its dice: its reloads continue
 * on the recorded stream, never the ambient one.
 */

// The catalog adapter is mocked as in InteractiveSession.recovery.test.ts:
// recovery re-derives adapted units from `unitRef`, and this test is about
// dice, not the catalog.
jest.mock('../adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(),
}));

import type { IGameEvent, IGameSession, IGameUnit } from '@/types/gameplay';

import { LocalBattleRandomError } from '@/simulation/core/recoverLocalBattleRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  PSRTrigger,
} from '@/types/gameplay';
import { Facing, LockState, MovementType } from '@/types/gameplay';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import type { IAdaptedUnit } from '../types';

import { adaptUnit } from '../adapters/CompendiumAdapter';
import { GameEngine } from '../GameEngine';
import { InteractiveSession } from '../InteractiveSession';
import {
  advanceHostToEndWithQueuedPsr,
  makePsrFixtureHost,
  PSR_FIXTURE_OPPONENT,
  PSR_FIXTURE_PLAYER,
  queueWeaponPhaseCheck,
} from './InteractiveSession.psrEndFixture.test-helpers';

function adaptedStub(unitRef: string, side: GameSide): IAdaptedUnit {
  return {
    id: unitRef,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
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
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function storedCopy(events: readonly IGameEvent[]): IGameEvent[] {
  return JSON.parse(JSON.stringify(events)) as IGameEvent[];
}

/** The same End-phase position, as an old save stored it before seeds. */
function oldSaveAtEndWithQueuedPsr(): IGameSession {
  const host = makePsrFixtureHost();
  advanceHostToEndWithQueuedPsr(host);
  const live = host.getSession();
  return hydrateGameSessionFromEvents(
    live.id,
    historicalBattleEvents(storedCopy(live.events)),
  );
}

const FIXTURE_UNITS: readonly IGameUnit[] = [
  {
    id: PSR_FIXTURE_PLAYER,
    name: 'Atlas',
    side: GameSide.Player,
    unitRef: PSR_FIXTURE_PLAYER,
    pilotRef: 'pilot-player',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: PSR_FIXTURE_OPPONENT,
    name: 'Marauder',
    side: GameSide.Opponent,
    unitRef: PSR_FIXTURE_OPPONENT,
    pilotRef: 'pilot-opponent',
    gunnery: 4,
    piloting: 5,
  },
];

/** A current local battle from GameEngine, with its dice recorded. */
function currentLocalBattle(): InteractiveSession {
  return new GameEngine({
    seed: 7,
    mapRadius: 5,
    turnLimit: 30,
  }).createInteractiveSession(
    [
      {
        ...adaptedStub(PSR_FIXTURE_PLAYER, GameSide.Player),
        position: { q: 0, r: 5 },
      },
    ],
    [
      {
        ...adaptedStub(PSR_FIXTURE_OPPONENT, GameSide.Opponent),
        position: { q: 0, r: 4 },
        facing: Facing.South,
      },
    ],
    FIXTURE_UNITS,
  );
}

function psrResolved(session: InteractiveSession): readonly unknown[] {
  return session
    .getSession()
    .events.filter((event) => event.type === GameEventType.PSRResolved)
    .map((event) => event.payload);
}

async function endTurnWithAmbient(
  session: IGameSession,
  value: number,
): Promise<{ readonly payloads: readonly unknown[]; readonly reads: number }> {
  const recovered = await InteractiveSession.fromSessionAsync(session);
  const random = jest.spyOn(Math, 'random').mockReturnValue(value);
  try {
    recovered.advancePhase(); // End -> next turn: resolves the queued PSR
    return {
      payloads: psrResolved(recovered),
      reads: random.mock.calls.length,
    };
  } finally {
    random.mockRestore();
  }
}

describe('InteractiveSession.fromSessionAsync without a persisted seed', () => {
  beforeEach(() => {
    (adaptUnit as jest.Mock).mockImplementation(
      async (unitRef: string, options: { side: GameSide }) =>
        adaptedStub(unitRef, options.side),
    );
  });

  it('loads an old save and finishes the turn, rolling the PSR as main did', async () => {
    const snapshot = oldSaveAtEndWithQueuedPsr();
    expect(snapshot.events[0].payload).toMatchObject({
      replayFidelityVersion: 2,
    });
    expect(snapshot.config.seed).toBeUndefined();
    expect(snapshot.config.houseRules).toBeUndefined();
    const recovered = await InteractiveSession.fromSessionAsync(snapshot);
    const turnBefore = recovered.getState().turn;

    const random = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    let thrown: unknown;
    try {
      recovered.advancePhase(); // End -> next turn: resolves the queued PSR
    } catch (error) {
      thrown = error;
    }
    const ambientReads = random.mock.calls.length;
    random.mockRestore();

    expect(thrown).toBeUndefined();
    // The legacy unseeded roller: the same ambient d6 main used.
    expect(ambientReads).toBeGreaterThan(0);
    expect(recovered.getState().turn).toBe(turnBefore + 1);
    expect(psrResolved(recovered)).toHaveLength(1);
  });

  it('does not give two loads of the same old save fixed dice', async () => {
    const snapshot = oldSaveAtEndWithQueuedPsr();

    const low = await endTurnWithAmbient(snapshot, 0.0);
    const high = await endTurnWithAmbient(snapshot, 0.99);

    // The dice follow the ambient source, so a fixed seed would make these equal.
    expect(low.reads).toBeGreaterThan(0);
    expect(high.reads).toBeGreaterThan(0);
    expect(low.payloads).toHaveLength(1);
    expect(high.payloads).toHaveLength(1);
    expect(low.payloads[0]).toMatchObject({ passed: false });
    expect(high.payloads[0]).toMatchObject({ passed: true });
    expect(low.payloads).not.toEqual(high.payloads);
  });

  it('rolls a check that waits in the middle of a round once, on the recorded dice', async () => {
    const live = currentLocalBattle();
    for (let phase = 0; phase < 3; phase += 1) live.advancePhase();
    // The weapon phase of an earlier version asked, and left it for the End.
    queueWeaponPhaseCheck(live);
    const stored = live.getSession();
    expect(stored.currentState.phase).toBe(GamePhase.PhysicalAttack);
    const loaded = await InteractiveSession.fromSessionAsync(
      hydrateGameSessionFromEvents(stored.id, storedCopy(stored.events)),
    );
    expect(psrResolved(loaded)).toHaveLength(0);

    for (const battle of [loaded, live]) {
      battle.advancePhase();
      expect(psrResolved(battle)).toHaveLength(1);
      while (battle.getState().turn === 1) battle.advancePhase();
      expect(psrResolved(battle)).toHaveLength(1);
    }
    expect(psrResolved(loaded)).toEqual(psrResolved(live));
  });

  it('does not roll again what a phase rolled before the battle was loaded', async () => {
    const live = currentLocalBattle();
    for (let phase = 0; phase < 2; phase += 1) live.advancePhase();
    const { id, events, currentState } = live.getSession();
    expect(currentState.phase).toBe(GamePhase.WeaponAttack);
    live.appendEvent(
      createDamageAppliedEvent({
        gameId: id,
        sequence: events.length,
        turn: 1,
        unitId: PSR_FIXTURE_PLAYER,
        location: 'center_torso',
        damage: 20,
        armorRemaining: 11,
        structureRemaining: 21,
        locationDestroyed: false,
      }),
    );
    live.advancePhase();
    const rolled = psrResolved(live);
    expect(rolled).toMatchObject([
      {
        unitId: PSR_FIXTURE_PLAYER,
        reasonCode: PSRTrigger.PhaseDamage20Plus,
      },
    ]);

    const stored = live.getSession();
    expect(stored.currentState.phase).toBe(GamePhase.PhysicalAttack);
    const loaded = await InteractiveSession.fromSessionAsync(
      hydrateGameSessionFromEvents(stored.id, storedCopy(stored.events)),
    );
    for (const battle of [loaded, live]) {
      while (battle.getState().turn === 1) battle.advancePhase();
      expect(psrResolved(battle)).toEqual(rolled);
    }
  });

  it('continues a current local battle on its recorded dice, never the ambient source', async () => {
    const live = currentLocalBattle();
    advanceHostToEndWithQueuedPsr(live);
    const stored = live.getSession();
    expect(stored.config.seed).toBe(7);
    expect(stored.config.houseRules).toBeDefined();
    const snapshot = hydrateGameSessionFromEvents(
      stored.id,
      storedCopy(stored.events),
    );

    const low = await endTurnWithAmbient(snapshot, 0.0);
    const high = await endTurnWithAmbient(snapshot, 0.99);
    live.advancePhase();

    expect(low.reads).toBe(0);
    expect(high.reads).toBe(0);
    expect(low.payloads).toHaveLength(1);
    expect(low.payloads).toEqual(high.payloads);
    expect(low.payloads).toEqual(psrResolved(live));
  });

  it('refuses a current recorded-rules log whose dice were never recorded', async () => {
    const host = makePsrFixtureHost();
    advanceHostToEndWithQueuedPsr(host);
    const stored = host.getSession();
    expect(stored.config.houseRules).toBeDefined();

    await expect(
      InteractiveSession.fromSessionAsync(
        hydrateGameSessionFromEvents(stored.id, storedCopy(stored.events)),
      ),
    ).rejects.toThrow(LocalBattleRandomError);
  });
});
