/**
 * The dock offers a tool only to the unit that mounts one, and the dock and
 * the log call it by its name.
 */
import type { ITacticalCommandContext } from '@/types/gameplay';

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { buildPhysicalAttackCommands } from '../physicalAttackCommands';

const ctx = {
  phase: GamePhase.PhysicalAttack,
  canAct: true,
  targetUnitId: 'target',
  targetPhysicalAttackOptions: [
    { attackType: 'mining-drill', limb: 'rightArm' },
    { attackType: 'chain-whip', limb: 'leftArm' },
  ],
} as unknown as ITacticalCommandContext;

describe('tool attacks by name', () => {
  it('lists a command for each tool the unit mounts, and no other', () => {
    const labels = buildPhysicalAttackCommands(ctx).map(({ label }) => label);
    expect(labels).toEqual(
      expect.arrayContaining(['Mining Drill', 'Chain Whip']),
    );
    expect(labels).not.toContain('Chainsaw');
  });

  it.each([
    [true, 'Physical Mining Drill HIT'],
    [false, 'Physical Mining Drill MISSED'],
  ])('names the tool in the log, hit %s', (hit, text) => {
    const event = {
      type: GameEventType.PhysicalAttackResolved,
      payload: {
        attackerId: 'attacker',
        targetId: 'target',
        attackType: 'mining-drill',
        roll: 8,
        toHitNumber: 6,
        hit,
      },
    } as unknown as IGameEvent;
    expect(formatEvent(event).text).toContain(text);
  });
});
