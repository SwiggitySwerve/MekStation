import { COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMovementBaselineSchemaPack';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { deriveState } from '@/utils/gameplay/gameState';

import { c3NetworkChoices, chooseC3Network } from '../order';
import { hydrateC3NetworkStateFromGameState } from '../stateHydration';

function unit(
  id: string,
  role: 'master' | 'slave',
  side = GameSide.Player,
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    c3Equipment: [{ role, sourceEquipmentId: role }],
  };
}

/** Two masters a side, so nothing links by itself. */
function battle(
  own = [unit('m1', 'master'), unit('m2', 'master'), unit('s1', 'slave')],
): IGameSession {
  return startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        ...own,
        unit('foe-m', 'master', GameSide.Opponent),
        unit('foe-s', 'slave', GameSide.Opponent),
      ],
    ),
    GameSide.Player,
  );
}

const links = (session: IGameSession) =>
  (session.currentState.c3Network?.networks ?? [])
    .filter((network) => network.teamId === GameSide.Player)
    .map((network) => network.members.map((m) => m.entityId));

function event(
  session: IGameSession,
  type: GameEventType,
  more: Partial<IGameEvent>,
): IGameSession {
  const next = {
    id: `${type}-${session.events.length}`,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: session.createdAt,
    turn: 1,
    phase: GamePhase.Movement,
    type,
    payload: {},
    ...more,
  } as IGameEvent;
  return { ...session, events: [...session.events, next] };
}

/** Turn 3, on which `unitId` arrives. */
function arrival(session: IGameSession, unitId: string): IGameSession {
  const base = (from: IGameSession, type: GameEventType, actor?: string) =>
    createEventBase(
      from.id,
      from.events.length,
      type,
      3,
      GamePhase.Initiative,
      actor,
    );
  const turn = appendEvent(session, {
    ...base(session, GameEventType.TurnStarted),
    payload: {},
  } as IGameEvent);
  return appendEvent(turn, {
    ...base(turn, GameEventType.UnitArrived, unitId),
    payload: {
      unitId,
      position: { q: 0, r: 8 },
      facing: Facing.North,
      turn: 3,
    },
  });
}

const late = (id: string, role: 'master' | 'slave') => ({
  ...unit(id, role),
  arrivesOnTurn: 3,
});

describe('the C3 choice given in the battle', () => {
  it('records the choice so that the fold of the log gives the network', () => {
    const chosen = chooseC3Network(battle(), 's1', 'm2');
    expect(links(chosen)).toEqual([['m2', 's1']]);
    expect(deriveState(chosen.id, chosen.events).c3Network).toEqual(
      chosen.currentState.c3Network,
    );
    const last = chosen.events.at(-1)!;
    expect(last.type).toBe(GameEventType.C3NetworkChosen);
    const schema = COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK.find(
      (registered) => registered.eventType === last.type,
    );
    expect(schema?.schemas[0].parse(last.payload)).toEqual(last.payload);
  });

  it('offers one choice for each network and none for the computer to guess', () => {
    expect(
      c3NetworkChoices(battle(), 's1').map((choice) => choice.peerId),
    ).toEqual(['m1', 'm2']);
    const chosen = chooseC3Network(battle(), 's1', 'm1');
    expect(
      c3NetworkChoices(chosen, 's1').map((choice) => choice.peerId),
    ).toEqual(['m2', null]);
  });

  it('forms a company that the fold of the log gives again', () => {
    const lance = chooseC3Network(battle(), 's1', 'm2');
    expect(
      c3NetworkChoices(lance, 'm2').map(({ peerId, headId }) => [
        peerId,
        headId,
      ]),
    ).toEqual([
      ['m1', 'm1'],
      [null, undefined],
    ]);
    const company = chooseC3Network(lance, 'm2', 'm1');
    expect(links(company)).toEqual([['m1', 'm2', 's1']]);
    expect(deriveState(company.id, company.events).c3Network).toEqual(
      company.currentState.c3Network,
    );
    // A master that leaves releases its slaves (C3Util.java:293-355).
    expect(links(chooseC3Network(company, 'm2', null))).toEqual([]);
  });

  it('replays an order recorded before companies as it did', () => {
    const chosen = chooseC3Network(battle(), 's1', 'm2');
    expect(
      chosen.currentState.c3Network?.networks.find(
        (network) => network.teamId === GameSide.Player,
      ),
    ).toEqual({
      networkId: 'player-c3-master-slave-1',
      type: 'master-slave',
      teamId: GameSide.Player,
      members: ['m2', 's1'].map((entityId) => ({
        entityId,
        teamId: GameSide.Player,
        role: entityId === 's1' ? 'slave' : 'master',
        position: expect.anything(),
        operational: true,
        ecmDisrupted: false,
      })),
    });
  });

  it('refuses another side, and closes once that side has moved', () => {
    const session = battle();
    expect(chooseC3Network(session, 's1', 'foe-m')).toBe(session);
    const moved = event(session, GameEventType.MovementLocked, {
      actorId: 'm1',
      payload: { unitId: 'm1' },
    });
    expect(c3NetworkChoices(moved, 's1')).toEqual([]);
    expect(chooseC3Network(moved, 's1', 'm1')).toBe(moved);
  });
});

describe('the C3 links of a reinforcement', () => {
  it('works in the network of the opening once it is on the board', () => {
    const opening = battle([unit('m1', 'master'), late('s1', 'slave')]);
    expect(links(opening)).toEqual([['m1', 's1']]);
    const working = (session: IGameSession) =>
      hydrateC3NetworkStateFromGameState(session.currentState)?.networks.map(
        ({ teamId }) => teamId,
      );
    expect(working(opening)).not.toContain(GameSide.Player);
    expect(working(arrival(opening, 's1'))).toContain(GameSide.Player);
  });

  it('chooses between two masters on the turn it arrives, until its side moves', () => {
    const opening = battle([
      unit('m1', 'master'),
      unit('m2', 'master'),
      late('s1', 'slave'),
    ]);
    expect(c3NetworkChoices(opening, 's1')).toEqual([]);
    const arrived = arrival(opening, 's1');
    expect(c3NetworkChoices(arrived, 's1').map((c) => c.peerId)).toEqual([
      'm1',
      'm2',
    ]);
    const chosen = chooseC3Network(arrived, 's1', 'm2');
    expect(links(chosen)).toEqual([['m2', 's1']]);
    expect(deriveState(chosen.id, chosen.events).c3Network).toEqual(
      chosen.currentState.c3Network,
    );
    const moved = event(arrived, GameEventType.MovementLocked, {
      actorId: 'm1',
      turn: 3,
    });
    expect(chooseC3Network(moved, 's1', 'm2')).toBe(moved);
  });

  it('leaves out who was left out, who may then join only the unit that came', () => {
    const opening = battle([
      unit('m1', 'master'),
      unit('s1', 'slave'),
      late('m2', 'master'),
    ]);
    const linked = chooseC3Network(opening, 's1', 'm1');
    const alone = chooseC3Network(linked, 's1', null);
    const arrived = arrival(alone, 'm2');
    expect(links(arrived)).toEqual([]);
    expect(c3NetworkChoices(arrived, 's1').map((c) => c.peerId)).toEqual([
      'm2',
    ]);
    expect(chooseC3Network(arrived, 's1', 'm1')).toBe(arrived);
  });
});
