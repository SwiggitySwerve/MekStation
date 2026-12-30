import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
} from '@/utils/gameplay/gameEvents';

import { replayEventLine, replayUnitNames } from '../replayEventLines';

const event = (
  sequence: number,
  type: GameEventType,
  phase: GamePhase,
  payload: unknown,
): IGameEvent =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    timestamp: '2026-12-22T00:00:00.000Z',
    turn: 1,
    phase,
    type,
    payload,
  }) as IGameEvent;

const opening = event(0, GameEventType.GameCreated, GamePhase.Initiative, {
  units: [
    { id: 'unit-player-1', name: 'Atlas' },
    { id: 'unit-opponent-1', name: 'Hunchback' },
    { id: 'unit-opponent-2', name: 'unit-opponent-2' },
  ],
});
const heat = (unitId: string) =>
  event(1, GameEventType.HeatGenerated, GamePhase.Heat, {
    unitId,
    amount: 2,
    source: 'movement',
    newTotal: 6,
  });
const line = (events: readonly IGameEvent[], index: number) =>
  replayEventLine(events, index, replayUnitNames(events));

it('describes the forces on the opening board at the first event', () => {
  expect(line([opening], 0).text).toBe('Forces deployed');
});

it('names the unit and says what happened instead of listing payload fields', () => {
  expect(line([opening, heat('unit-opponent-1')], 1)).toMatchObject({
    actor: 'Hunchback',
    text: 'Heat +2 from moving (total: 6)',
    icon: 'heat',
  });
});

it('never prints a raw unit id for a unit the recording does not name', () => {
  for (const id of ['unit-opponent-2', 'unit-opponent-9']) {
    const result = line([opening, heat(id)], 1);
    expect(result.actor).toBe('Unidentified unit');
    expect(result.text).not.toContain(id);
  }
  const kick = event(
    2,
    GameEventType.PhysicalAttackDeclared,
    GamePhase.PhysicalAttack,
    {
      attackerId: 'unit-player-1',
      targetId: 'unit-opponent-9',
      attackType: 'kick',
      toHitNumber: 6,
    },
  );
  expect(line([opening, kick], 1).text).toBe(
    'Physical attack declared: kick vs Unidentified unit, needs 6+',
  );
});

it('reads a shot with the weapon names revealed so far', () => {
  const attack = {
    gameId: 'g',
    turn: 1,
    attackerId: 'unit-player-1',
    targetId: 'unit-opponent-1',
    toHitNumber: 7,
  };
  const declared = createAttackDeclaredEvent(
    attack.gameId,
    1,
    attack.turn,
    attack.attackerId,
    attack.targetId,
    ['mount'],
    attack.toHitNumber,
    [],
    [{ weaponId: 'mount', weaponName: 'Medium Laser', damage: 5, heat: 3 }],
  );
  const resolved = createAttackResolvedEvent({
    ...attack,
    sequence: 2,
    weaponId: 'mount',
    hit: false,
    roll: 5,
  });
  const events = [opening, declared, resolved];
  expect(line(events, 2)).toMatchObject({
    actor: 'Atlas',
    text: 'Medium Laser missed Hunchback (rolled 5, needed 7+)',
    icon: 'miss',
  });
  // Without the declaration the mount id stays private.
  expect(line([opening, resolved], 1).text).not.toContain('mount');
});

it('falls back to the event type when an imported record is incomplete', () => {
  for (const payload of [null, {}, { unitId: 'unit-player-1' }]) {
    const broken = event(
      1,
      GameEventType.HeatGenerated,
      GamePhase.Heat,
      payload,
    );
    const { text } = line([opening, broken], 1);
    expect(text).toBe('Heat Generated');
  }
  const attack = event(
    1,
    GameEventType.AttackDeclared,
    GamePhase.WeaponAttack,
    { attackerId: 'unit-player-1' },
  );
  // Hidden information cuts an attack in the same way.
  expect(line([opening, attack], 1).text).toBe('Fired');
  const roll = event(
    1,
    GameEventType.InitiativeRolled,
    GamePhase.Initiative,
    {},
  );
  expect(line([opening, roll], 1).text).toBe('Initiative Rolled');
});

it('survives a recording with no opening', () => {
  expect(replayUnitNames([heat('a')])).toEqual({});
  expect(
    replayUnitNames([
      event(0, GameEventType.GameCreated, GamePhase.Initiative, {
        units: [null, { id: 4, name: 'X' }],
      }),
    ]),
  ).toEqual({});
});

it('names the bomb whose hits follow it', () => {
  const shot = { attackerId: 'unit-player-1', weaponId: 'bomb-inferno' };
  const bomb = event(
    1,
    GameEventType.HexAttackResolved,
    GamePhase.WeaponAttack,
    {
      ...shot,
      weaponName: 'Inferno Bomb',
      hex: { q: 0, r: 0 },
      hit: true,
      roll: 9,
      toHitNumber: 6,
    },
  );
  const burned = event(
    2,
    GameEventType.AttackResolved,
    GamePhase.WeaponAttack,
    {
      ...shot,
      targetId: 'unit-opponent-1',
      hit: true,
      damage: 0,
      targetHeat: 10,
    },
  );
  expect(line([opening, bomb, burned], 2).text).toMatch(
    /^Inferno Bomb hit Hunchback/,
  );
});
