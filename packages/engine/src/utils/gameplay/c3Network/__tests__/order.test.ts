import {
  createSealedChoiceReveal,
  filterSealedChoices,
  isMatchWireSealedDeclaration,
  sealedDeclarationsRevealedBy,
} from '@/lib/battle-session/sealedChoices';
import { COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMovementBaselineSchemaPack';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';

import {
  c3NetworkChoices,
  chooseC3Network,
  mayChooseC3Network,
} from '../order';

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
function battle(): IGameSession {
  return startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        unit('m1', 'master'),
        unit('m2', 'master'),
        unit('s1', 'slave'),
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

  it('refuses another side, and closes once that side has moved', () => {
    const session = battle();
    expect(chooseC3Network(session, 's1', 'foe-m')).toBe(session);
    const moved = event(session, GameEventType.MovementLocked, {
      actorId: 'm1',
      payload: { unitId: 'm1' },
    });
    expect(mayChooseC3Network(moved, 's1')).toBe(false);
    expect(mayChooseC3Network(moved, 'foe-s')).toBe(true);
    expect(chooseC3Network(moved, 's1', 'm1')).toBe(moved);
  });

  it('shows the choice to its side only, until the battle is over', () => {
    let session = chooseC3Network(battle(), 's1', 'm1');
    const choice = session.events.at(-1)!;
    expect(isMatchWireSealedDeclaration(choice)).toBe(true);
    const rival = () =>
      filterSealedChoices(session, new Set(['foe-m', 'foe-s']));

    session = event(session, GameEventType.PhaseChanged, {
      payload: {
        fromPhase: GamePhase.Movement,
        toPhase: GamePhase.WeaponAttack,
      },
    });
    const close = session.events.at(-1)!;
    expect(rival()).not.toContain(choice);
    expect(sealedDeclarationsRevealedBy(session.events, close)).toEqual([]);
    // Also for a choice made after the movement phase had opened.
    expect(
      sealedDeclarationsRevealedBy(
        [{ ...choice, phase: GamePhase.Movement }, close],
        close,
      ),
    ).toEqual([]);
    expect(filterSealedChoices(session, new Set(['s1']))).toContain(choice);

    session = event(session, GameEventType.GameEnded, {});
    expect(rival()).toContain(choice);
    // Under fog nothing that names a hidden unit is opened.
    expect(
      createSealedChoiceReveal(session.events, choice.sequence + 9)(
        choice,
        () => false,
        () => false,
      ),
    ).toBe(false);
  });
});
