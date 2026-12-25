/**
 * In a fog-of-war match an indirect-fire event must not name a spotter the
 * viewer cannot see. The stored event keeps it; the viewer's frame, the
 * client replay check and every reader of the frame work without it.
 */

import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  makeState,
  makeUnit,
} from '@/lib/multiplayer/server/__tests__/fogOfWar.creditRedaction.test-helpers';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { createAttackResolvedEvent } from '@/utils/gameplay/gameEvents';
import {
  createIndirectFireForwardObserverEvent,
  createIndirectFireSpotterLostEvent,
  createIndirectFireSpotterSelectedEvent,
} from '@/utils/gameplay/gameEvents/combatIndirectFire';
import { createSpottingDeclaredEvent } from '@/utils/gameplay/gameEvents/status';

const GAME = 'spotter-match';
const SPOTTER = 'hidden-spotter-77';
/** `pid_a` and `pid_a2` share the firing side; `pid_b` is the enemy. */
const OWN_SIDE = ['pid_a', 'pid_a2'];
const ENEMY = 'pid_b';
const TARGET_HEX = { q: 0, r: 0 };

/** The enemy sees 10 hexes: the attacker at 5, the spotter only if near. */
function state(spotterHexes: number): IGameState {
  const at = (id: string, side: GameSide, q: number) => ({
    ...makeUnit(id, side),
    position: { q, r: 0 },
  });
  return {
    ...makeState(),
    gameId: GAME,
    sideOwners: undefined,
    sideAssignments: [
      { playerId: 'pid_a', side: GameSide.Player },
      { playerId: 'pid_a2', side: GameSide.Player },
      { playerId: ENEMY, side: GameSide.Opponent },
    ],
    units: {
      attacker: at('attacker', GameSide.Player, 5),
      [SPOTTER]: at(SPOTTER, GameSide.Player, spotterHexes),
      target: at('target', GameSide.Opponent, 0),
    },
  } as IGameState;
}
const HIDDEN = 30;
const VISIBLE = 6;

const shot = [GAME, 3, 3, 'attacker', SPOTTER, 'lrm-1', TARGET_HEX] as const;
const stored: readonly IGameEvent[] = [
  createIndirectFireSpotterSelectedEvent(...shot, 1),
  {
    ...createIndirectFireForwardObserverEvent(...shot, 1),
    sequence: 4,
  },
  {
    ...createIndirectFireSpotterLostEvent(
      ...shot,
      'los',
      'Spotter destroyed before resolution',
    ),
    sequence: 5,
  },
];

const view = (event: IGameEvent, playerId: string, spotterHexes: number) =>
  filterEventForPlayer(event, playerId, state(spotterHexes), {
    fogOfWar: true,
  });

/** What the enemy who cannot see the spotter is sent. */
const delivered = (): IGameEvent[] =>
  stored.flatMap((event) => view(event, ENEMY, HIDDEN) ?? []);

const seed = {
  id: 'seed',
  gameId: GAME,
  sequence: 0,
  timestamp: '2026-12-24T00:00:00.000Z',
  type: GameEventType.GameCreated,
  turn: 0,
  phase: GamePhase.Initiative,
  payload: {
    config: {
      mapRadius: 40,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units: ['attacker', SPOTTER, 'target'].map((id) => ({
      id,
      name: id === SPOTTER ? 'Raven RVN-3L' : id,
      side: id === 'target' ? GameSide.Opponent : GameSide.Player,
      unitRef: id,
      pilotRef: `pilot-${id}`,
      gunnery: 4,
      piloting: 5,
    })),
  },
} as IGameEvent;

describe('indirect fire under fog of war', () => {
  it('sends an enemy who cannot see the spotter no trace of it', () => {
    expect(delivered().map((frame) => frame.type)).toEqual([
      GameEventType.IndirectFireSpotterSelected,
      GameEventType.IndirectFireForwardObserver,
    ]);
    for (const [index, frame] of delivered().entries()) {
      expect(JSON.stringify(frame)).not.toContain(SPOTTER);
      expect(frame.payload).not.toHaveProperty('spotterId');
      expect(frame.actorId).toBe('attacker');
      expect(stored[index]?.payload).toHaveProperty('spotterId', SPOTTER);
    }
  });

  it('tells nothing of the loss of a spotter the enemy never saw', () => {
    const lost = stored[2] as IGameEvent;
    expect(view(lost, ENEMY, HIDDEN)).toBeNull();
    expect(view(lost, ENEMY, VISIBLE)).toBe(lost);
  });

  it('names no hidden spotter in the result of an indirect shot', () => {
    const result = createAttackResolvedEvent({
      gameId: GAME,
      sequence: 6,
      turn: 3,
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: 'lrm-1',
      roll: 4,
      toHitNumber: 8,
      hit: false,
    });
    expect(JSON.stringify(view(result, ENEMY, HIDDEN))).not.toContain(SPOTTER);
  });

  it('withholds the spotting declaration of a hidden spotter', () => {
    const spotting = createSpottingDeclaredEvent(GAME, 2, 3, SPOTTER, 'target');
    expect(view(spotting, ENEMY, HIDDEN)).toBeNull();
  });

  it('leaves the event whole for both players of the spotting side', () => {
    for (const player of OWN_SIDE) {
      for (const event of stored) {
        expect(view(event, player, HIDDEN)).toEqual(event);
      }
    }
  });

  it('leaves the event whole for an enemy who sees the spotter', () => {
    for (const event of stored) {
      expect(view(event, ENEMY, VISIBLE)).toEqual(event);
    }
  });

  it.each([
    ['redacted', delivered, 3],
    ['stored', () => [...stored], 4],
  ])('passes the client replay check with %s events', (_form, events, size) => {
    const mirror = buildMirrorSessionGated([seed, ...events()]);
    if (mirror.kind !== 'session') throw new Error(JSON.stringify(mirror));
    expect(mirror.events).toHaveLength(size);
  });

  it('says an unseen spotter in the event log', () => {
    expect(delivered().map((event) => formatEvent(event).text)).toEqual([
      'Indirect fire: spotted by an unseen spotter (+1 TN)',
      'Indirect fire: an unseen Forward Observer cancels walking penalty',
    ]);
  });

  it('names an unseen spotter in the battle log row', () => {
    const rows = replayLog([seed, ...delivered()]).flatMap((turn) => turn.rows);
    expect(rows.find((row) => row.spotted)?.target).toEqual({
      name: 'an unseen spotter',
    });
    expect(JSON.stringify(rows.slice(1))).not.toMatch(/undefined|hidden-spot/);
  });
});
