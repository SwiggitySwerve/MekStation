/**
 * A seated player may command only units on their own side.
 *
 * Measured 2026-08-26: before this guard a seated OPPONENT moved a
 * Player-side mech and the server committed it (movement_declared +
 * movement_locked, position changed). Authorization could not catch it:
 * a Move claims no forceId, so the force-scope subset check passes on an
 * empty claim, and the engine dispatch handler is `(session, intent)` -
 * it never receives the commanding principal at all.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';

import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import { recordPayload } from '@/engine/__tests__/recordHit';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase } from '@/types/gameplay';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IGameUnit,
} from '@/types/gameplay';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  GmCorrectionIntentSchema,
  type IIntent,
  nowIso,
} from '@/types/multiplayer/Protocol';
import { gmEquipmentCorrection } from '@/utils/gameplay/gmEquipmentCorrection';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';

const MATCH = 'm-seated';
const BIN = {
  binId: 'left_torso-0-ac-20-ammo',
  weaponType: 'ac-20',
  location: 'left_torso',
  maxRounds: 5,
  damagePerRound: 20,
  isExplosive: true,
} as const;

function adapted(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing: side === GameSide.Player ? Facing.South : Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeMediumLaser(id + '-laser')],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as unknown as IAdaptedUnit;
}

function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: 'default',
    gunnery: 4,
    piloting: 5,
  };
}

function makeSocket() {
  const sent: unknown[] = [];
  return {
    send(data: string) {
      sent.push(JSON.parse(data));
    },
    close() {},
    readyState: 1,
    sent,
  };
}

/**
 * Boots a real host with two seated humans and two Player-side mechs.
 *
 * `coop` decides the ONLY thing that differs between the two cases: a
 * co-op match carries a `coopCampaign` and pools both players' units on
 * the shared `player` side, so a seat's side says nothing about who owns
 * a mech. A versus match has no campaign and the sides mean what they
 * say.
 */
async function makeHost(coop: boolean, sequencedTurns = false) {
  const matchId = coop ? 'm-coop' : 'm-versus';
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  await store.createMatch({
    matchId,
    hostPlayerId: 'pA',
    playerIds: ['pA', 'pB'],
    // Both shapes seat the guest on bravo, which `lobbySideAssignments`
    // resolves to `opponent` either way.
    sideAssignments: [
      { playerId: 'pA', side: 'player' },
      { playerId: 'pB', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 6, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1')
        return { ...seat, occupant: { playerId: 'pA', displayName: 'A' } };
      if (seat.slotId === 'bravo-1')
        return { ...seat, occupant: { playerId: 'pB', displayName: 'B' } };
      return seat;
    }),
    roomCode: coop ? 'COOP01' : 'SEAT01',
    ...(coop
      ? {
          coopCampaign: {
            campaignId: 'camp-1',
            state: {},
            arbitrationMode: 'host-review' as const,
          },
        }
      : {}),
  } as Parameters<InMemoryMatchStore['createMatch']>[0]);

  const host = ServerMatchHost.create(matchId, store, {
    sequencedTurns,
    mapRadius: 6,
    turnLimit: 5,
    random: new SeededRandom(9),
    grid: createMinimalGrid(6),
    playerUnits: [
      adapted('unit-A', GameSide.Player, { q: 0, r: 0 }),
      adapted('unit-A2', GameSide.Player, { q: 2, r: 0 }),
    ],
    opponentUnits: [adapted('unit-foe', GameSide.Opponent, { q: 0, r: 3 })],
    gameUnits: [
      gameUnit('unit-A', GameSide.Player),
      gameUnit('unit-A2', GameSide.Player),
      { ...gameUnit('unit-foe', GameSide.Opponent), ammoConstruction: [BIN] },
    ],
    diceSeed: 9,
  });
  await Promise.resolve();
  await Promise.resolve();

  expect(await host.admitSocket(makeSocket(), 'pA')).not.toBeNull();
  expect(await host.admitSocket(makeSocket(), 'pB')).not.toBeNull();

  // Into the movement phase.
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pA',
      intentId: 'adv',
      intent: { kind: 'AdvancePhase' },
    } as unknown as IIntent,
    'conn-a',
    'pA',
  );

  const posOf = (unitId: string) =>
    host.getSessionForTests().currentState.units[unitId]?.position;

  // Walk one hex from wherever the host actually deployed the unit.
  const move = async (sender: string, unitId: string) => {
    const live = posOf(unitId);
    const before = JSON.stringify(live);
    const out = await host.handleIntent(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: sender,
        intentId: `mv-${sender}-${unitId}`,
        intent: {
          kind: 'Move',
          unitId,
          to: { q: live?.q ?? 0, r: (live?.r ?? 0) - 1 },
          facing: 0,
          movementType: 'walk',
        },
      } as unknown as IIntent,
      `conn-${sender}`,
      sender,
    );
    return {
      frames: out as readonly { kind: string; code?: string }[],
      moved: JSON.stringify(posOf(unitId)) !== before,
    };
  };

  return { move, host, matchId, store };
}

describe('ServerMatchHost unit ownership', () => {
  it('refuses a command for a unit on a side the caller does not hold', async () => {
    const { move } = await makeHost(false);

    // CONTROL: the owner moves their own unit. This must keep working -
    // a guard that refused everyone would pass the row below while
    // breaking the game.
    const own = await move('pA', 'unit-A');
    expect(own.moved).toBe(true);
    expect(own.frames.some((f) => f.kind === 'Error')).toBe(false);

    // GUARD: the opponent moves a Player-side mech that is not theirs.
    const foreign = await move('pB', 'unit-A2');
    expect(
      foreign.frames.some(
        (f) => f.kind === 'Error' && f.code === 'INVALID_INTENT',
      ),
    ).toBe(true);
    // And it must not have moved: refusing loudly while committing anyway
    // is not a fix.
    expect(foreign.moved).toBe(false);
  });

  it('does not refuse a co-op guest, whose side is not their ownership', async () => {
    // Co-op pools every deploying player's units onto the shared `player`
    // side while the guest still sits in a `bravo` seat, so a side check
    // reads a co-op teammate as an intruder and locks them out of the
    // whole roster. Side is simply not an ownership signal here.
    const { move } = await makeHost(true);

    const guest = await move('pB', 'unit-A2');
    expect(guest.frames.some((f) => f.kind === 'Error')).toBe(false);
    expect(guest.moved).toBe(true);
  });
});

it('checks the authenticated seat before accepting an order or passing a unit', async () => {
  const { host, matchId } = await makeHost(false, true);
  const read = () => host.getSessionForTests();
  const winner = read().currentState.initiativeWinner;
  expect(winner).toBeDefined();
  expect(read().currentState.firstMover).toBeUndefined();
  let serial = 0;
  const submit = (playerId: string, intent: IIntent['intent']) =>
    host.handleIntent(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId,
        intentId: 'order-' + serial++,
        intent,
      } as IIntent,
      'conn-' + playerId,
      playerId,
    );
  const choice = { kind: 'AdvancePhase', firstMover: GameSide.Player } as const;
  const before = read().events.length;
  // Both players pressed Roll Initiative; the second press changes nothing.
  expect(
    (await submit('pB', { kind: 'AdvancePhase' })).map((m) => m.kind),
  ).toEqual(['IntentAck']);
  expect(read().events).toHaveLength(before);
  const playerWon = winner === GameSide.Player;
  expect(
    (await submit(playerWon ? 'pB' : 'pA', choice)).some(
      (m) => m.kind === 'Error',
    ),
  ).toBe(true);
  expect(read().events).toHaveLength(before);
  expect(
    (await submit(playerWon ? 'pA' : 'pB', choice)).some(
      (m) => m.kind === 'Error',
    ),
  ).toBe(false);
  expect(read().currentState.firstMover).toBe(GameSide.Player);
  const beforeInvalid = read();
  const refused = await submit('pA', {
    kind: 'Physical',
    attackerId: 'unit-A',
    targetId: 'unit-foe',
    attackType: 'punch',
  });
  expect(refused).toContainEqual(
    expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
  );
  expect(read().events).toEqual(beforeInvalid.events);
  expect(read().currentState).toEqual(beforeInvalid.currentState);
  const pass = { kind: 'Pass', unitId: 'unit-A' } as const;
  expect((await submit('pB', pass)).some((m) => m.kind === 'Error')).toBe(true);
  expect((await submit('pA', pass)).some((m) => m.kind === 'Error')).toBe(
    false,
  );
  expect(read().currentState.units['unit-A'].lockState).toBe(LockState.Locked);
  expect(
    (await submit('pB', { kind: 'Pass', unitId: 'unit-foe' })).some(
      (m) => m.kind === 'Error',
    ),
  ).toBe(false);
  expect(
    (await submit('pA', { kind: 'Pass', unitId: 'unit-A2' })).some(
      (m) => m.kind === 'Error',
    ),
  ).toBe(false);
  const { turn, phase } = read().currentState;
  const endMovement = { kind: 'AdvancePhase', from: { turn, phase } } as const;
  await submit('pA', endMovement);
  expect(read().currentState.phase).toBe(GamePhase.WeaponAttack);
  // The other player's press for the same phase does not end this one.
  const afterMovement = read().events.length;
  expect((await submit('pB', endMovement)).map((m) => m.kind)).toEqual([
    'IntentAck',
  ]);
  expect(read().events).toHaveLength(afterMovement);
  const all: IIntent['intent'] = {
    kind: 'Attack',
    attackerId: 'unit-A',
    targetId: 'unit-foe',
    weaponIds: ['all-weapons'],
  };
  const beforeAttack = read().events.length;
  expect(
    (await submit('pA', { ...all, targetId: 'unit-A2' })).some(
      (m) => m.kind === 'Error',
    ),
  ).toBe(true);
  expect(read().events).toHaveLength(beforeAttack);
  expect((await submit('pA', all)).filter((m) => m.kind === 'Error')).toEqual(
    [],
  );
  const declarations = read().events.filter(
    (e) => e.type === GameEventType.AttackDeclared,
  );
  expect(declarations).toHaveLength(1);
  expect(JSON.stringify(declarations[0].payload)).toContain('unit-A-laser');
  expect(JSON.stringify(declarations[0].payload)).not.toContain('all-weapons');
  expect(
    read().events.some((e) => e.type === GameEventType.AttackResolved),
  ).toBe(false);
});

it('restores a gun for everyone, also for a guest who comes back', async () => {
  const { host, matchId, store } = await makeHost(false);
  const hitSequence = recordPayload(
    Reflect.get(host, 'session') as InteractiveSession,
    GameEventType.CriticalHitResolved,
    {
      unitId: 'unit-foe',
      location: 'left_arm',
      slotIndex: 5,
      componentType: 'weapon',
      componentName: 'Medium Laser',
      weaponId: 'unit-foe-laser',
      effect: 'Weapon destroyed',
      destroyed: true,
    },
  );
  await store.appendEvent(
    matchId,
    host.getSessionForTests().events[hitSequence],
  );
  const lost = () =>
    host.getSessionForTests().currentState.units['unit-foe'].componentDamage
      ?.weaponsDestroyed;
  expect(lost()).toEqual(['unit-foe-laser']);
  const worked = gmEquipmentCorrection(host.getSessionForTests(), hitSequence);
  if ('refusal' in worked) throw new Error(worked.refusal);
  const correction = gmCorrectionSchema.parse(worked.correction);
  const send = async (playerId: string) =>
    (
      await host.handleIntent(
        {
          kind: 'Intent',
          matchId,
          ts: nowIso(),
          playerId,
          intentId: `restore-${playerId}`,
          intent: { kind: 'GmCorrection', correction },
        },
        `conn-${playerId}`,
        playerId,
      )
    ).find((frame) => frame.kind === 'Error');
  expect(await send('pB')).toMatchObject({
    reason: 'Only the host can correct the battle.',
  });
  expect(lost()).toEqual(['unit-foe-laser']);
  expect(await send('pA')).toBeUndefined();
  expect(lost()).toEqual([]);

  const back = makeSocket();
  await host.admitSocket(back, 'pB');
  await host.handleSessionJoin(
    back,
    'pB',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  // The test wrote the hit straight into the log, so nobody was sent it live
  // and its delivery number is late. The replay itself is in the log's order.
  const told = (back.sent as { kind: string; events?: object[] }[])
    .flatMap((frame) =>
      frame.kind === 'ReplayChunk' ? (frame.events ?? []) : [],
    )
    .map((event, sequence) => ({ ...event, sequence }));
  const seen = buildMirrorSession(told);
  expect(seen?.currentState.units).toEqual(
    host.getSessionForTests().currentState.units,
  );
});

it('sets heat and the rounds of a bin with one order, or neither', async () => {
  const { host, matchId, store } = await makeHost(false);
  const unitId = 'unit-foe';
  const order = async (heat: number, remainingRounds: number) => {
    const intent = GmCorrectionIntentSchema.parse({
      kind: 'GmCorrection',
      correction: [
        { family: 'heat', unitId, heat },
        { family: 'ammo', unitId, binId: BIN.binId, remainingRounds },
      ],
    });
    const frames = await host.handleIntent(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: 'pA',
        intentId: `both-${heat}-${remainingRounds}`,
        intent,
      },
      'conn-pA',
      'pA',
    );
    return frames.find((frame) => frame.kind === 'Error');
  };
  const held = () => {
    const foe = host.getSessionForTests().currentState.units[unitId];
    return [foe.heat, foe.ammoState?.[BIN.binId].remainingRounds];
  };

  // Six rounds do not fit, so the heat stays too.
  expect(await order(7, 6)).toMatchObject({ code: 'INVALID_INTENT' });
  expect(held()).toEqual([0, 5]);
  expect(await order(7, 2)).toBeUndefined();
  expect(held()).toEqual([7, 2]);
  expect(
    (await store.getEvents(matchId)).slice(-2).map(({ payload }) => payload),
  ).toMatchObject([
    { family: 'heat', heat: 7 },
    { family: 'ammo', remainingRounds: 2 },
  ]);
});

it('takes a correction from the host alone, for a unit on either side', async () => {
  const { host, matchId } = await makeHost(false);
  let serial = 0;
  const correct = async (playerId: string, heat: number) => {
    const frames = await host.handleIntent(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId,
        intentId: `gm-${serial++}`,
        intent: {
          kind: 'GmCorrection',
          correction: { family: 'heat', unitId: 'unit-foe', heat },
        },
      },
      `conn-${playerId}`,
      playerId,
    );
    return frames.find((frame) => frame.kind === 'Error');
  };
  const heat = () =>
    host.getSessionForTests().currentState.units['unit-foe']?.heat;

  expect(await correct('pB', 7)).toMatchObject({ code: 'INVALID_INTENT' });
  expect(heat()).toBe(0);

  expect(await correct('pA', 7)).toBeUndefined();
  expect(heat()).toBe(7);
  expect(host.getSessionForTests().events.at(-1)?.type).toBe(
    GameEventType.GmCorrectionApplied,
  );

  // The engine's own rules still decide which values fit.
  expect(await correct('pA', 7)).toMatchObject({ code: 'INVALID_INTENT' });
});

describe('a host who only watches', () => {
  const MASTER = 'game-master';
  const EYES = 'watcher';

  async function watched() {
    const { host, store, matchId } = await makeHost(false);
    const { seats } = await store.getMatchMeta(matchId);
    const watching = [MASTER, EYES].reduce(
      (held, playerId) =>
        addSpectatorSeat(held, { playerId, displayName: playerId }),
      seats!,
    );
    await store.updateMatchMeta(matchId, {
      hostPlayerId: MASTER,
      seats: watching,
    });
    let serial = 0;
    const order = async (playerId: string, intent: IIntent['intent']) =>
      (
        await host.handleIntent(
          {
            kind: 'Intent',
            matchId,
            ts: nowIso(),
            playerId,
            intentId: `watched-${serial++}`,
            intent,
          },
          `conn-${playerId}`,
          playerId,
        )
      ).find((frame) => frame.kind === 'Error');
    const heat = (value: number): IIntent['intent'] => ({
      kind: 'GmCorrection',
      correction: { family: 'heat', unitId: 'unit-foe', heat: value },
    });
    return { host, store, matchId, order, heat };
  }

  it('corrects the battle for everybody', async () => {
    const { host, order, heat } = await watched();
    const seen = await Promise.all(
      ['pA', 'pB', EYES, MASTER].map(async (playerId) => {
        const socket = makeSocket();
        await host.admitSocket(socket, playerId);
        return socket.sent;
      }),
    );
    expect(await order(MASTER, heat(7))).toBeUndefined();
    expect(host.getSessionForTests().currentState.units['unit-foe'].heat).toBe(
      7,
    );
    for (const sent of seen)
      expect(sent).toContainEqual(
        expect.objectContaining({
          kind: 'Event',
          event: expect.objectContaining({
            type: GameEventType.GmCorrectionApplied,
          }),
        }),
      );
  });

  it('does nothing else, and nobody else who watches or plays corrects', async () => {
    const { host, order, heat } = await watched();
    const before = host.getSessionForTests().events.length;
    for (const playerId of ['pA', 'pB', EYES])
      expect(await order(playerId, heat(7))).toMatchObject({
        code: 'INVALID_INTENT',
      });
    for (const intent of [
      { kind: 'AdvancePhase' },
      { kind: 'Concede', side: 'player' },
    ] as IIntent['intent'][])
      expect(await order(MASTER, intent)).toMatchObject({
        code: 'INVALID_INTENT',
      });
    expect(host.getSessionForTests().events).toHaveLength(before);
  });

  it('corrects nothing more once somebody else is the host', async () => {
    const { store, matchId, order, heat } = await watched();
    expect(await order(MASTER, heat(3))).toBeUndefined();
    await store.updateMatchMeta(matchId, { hostPlayerId: 'pA' });
    expect(await order(MASTER, heat(4))).toMatchObject({
      code: 'INVALID_INTENT',
    });
    expect(await order('pA', heat(4))).toBeUndefined();
  });
});
