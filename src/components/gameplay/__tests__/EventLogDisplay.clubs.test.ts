/**
 * Log wording and the dock orders for picking a club up and swinging it.
 */
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { replayLog } from '../battleLog/replayLogRows';
import { dealsNoDamage, needsNoRoll } from '../PhysicalAttackPanel.helpers';
import { buildPhysicalAttackCommands } from '../TacticalActionDock/commands/physicalAttackCommands';

const event = (type: GameEventType, payload: Record<string, unknown>) =>
  ({
    id: 'e',
    gameId: 'g',
    sequence: 1,
    timestamp: '',
    turn: 1,
    phase: GamePhase.PhysicalAttack,
    type,
    payload,
  }) as unknown as IGameEvent;

const found = {
  attackerId: 'p',
  targetId: 'p',
  attackType: 'find-club',
  roll: 0,
  toHitNumber: 0,
  hit: true,
  foundClub: 'tree',
};

it('logs the order and what was picked up, naming no target', () => {
  expect(
    formatEvent(event(GameEventType.PhysicalAttackDeclared, found)).text,
  ).toBe('Physical attack declared: Pick Up Club');
  expect(
    formatEvent(event(GameEventType.PhysicalAttackResolved, found)).text,
  ).toBe('Picked up a tree trunk');
});

it('logs a swing that loses the club', () => {
  const swing = { ...found, attackType: 'club', foundClub: undefined };
  expect(
    formatEvent(
      event(GameEventType.PhysicalAttackResolved, {
        ...swing,
        targetId: 'o',
        roll: 9,
        toHitNumber: 4,
        damage: 10,
        location: 'head',
        clubLost: true,
      }),
    ).text,
  ).toContain('. The club is lost');
});

it('rows the pick-up without a roll or a target', () => {
  const [turn] = replayLog(
    [event(GameEventType.PhysicalAttackResolved, found)],
    {},
  );
  expect(turn.rows.at(-1)).toMatchObject({
    text: 'Pick Up Club',
    result: 'tree trunk',
  });
  expect(turn.rows.at(-1)?.target).toBeUndefined();
});

it('shows a number only for a girder', () => {
  expect(needsNoRoll('find-club', 0)).toBe(true);
  expect(needsNoRoll('find-club', 7)).toBe(false);
  expect(dealsNoDamage('find-club')).toBe(true);
});

it('adds the dock orders only while the rules list them', () => {
  const labels = (types: readonly string[]) =>
    buildPhysicalAttackCommands({
      targetPhysicalAttackOptions: types.map((attackType) => ({ attackType })),
    } as unknown as Parameters<typeof buildPhysicalAttackCommands>[0])
      .map((command) => command.label)
      .filter((label) => label === 'Pick Up Club' || label === 'Club');
  expect(labels([])).toEqual([]);
  expect(labels(['find-club', 'club'])).toEqual(['Pick Up Club', 'Club']);
});
