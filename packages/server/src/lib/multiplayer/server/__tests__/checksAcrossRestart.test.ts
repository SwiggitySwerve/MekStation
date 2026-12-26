/**
 * A piloting check survives a restart in the middle of a round: one that waits
 * is rolled once at the end of the running phase, one already rolled is not
 * rolled again.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IPSRResolvedPayload } from '@/types/gameplay';

import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';
import {
  createDamageAppliedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';

import { CrewBattle } from './coopUnitControl.test-helpers';

const unitId = 'unit-host';
let battle: CrewBattle;

afterEach(async () => {
  await battle.dispose();
  jest.restoreAllMocks();
});

/** The phases in which the unit rolled for 20 points of damage. */
const rolledIn = () =>
  battle.host
    .getSessionForTests()
    .events.flatMap(({ type, phase, payload }) => {
      const check = payload as IPSRResolvedPayload;
      return type === GameEventType.PSRResolved &&
        check.unitId === unitId &&
        check.reasonCode === PSRTrigger.PhaseDamage20Plus
        ? [phase]
        : [];
    });

async function finishRound(): Promise<void> {
  while (battle.state.turn === 1) await battle.nextPhase('host');
}

describe.each([
  ['co-op mission', {}],
  ['hosted match', { teams: true }],
] as const)('a %s', (_, options) => {
  it('rolls a check that an earlier version left waiting, once', async () => {
    battle = await CrewBattle.open(options);
    await battle.untilPhase(GamePhase.PhysicalAttack);
    await battle.record((game, sequence) =>
      createPSRTriggeredEvent({
        gameId: game.id,
        sequence,
        turn: 1,
        phase: GamePhase.WeaponAttack,
        unitId,
        reason: '20+ damage this phase',
        additionalModifier: 1,
        triggerSource: PSRTrigger.PhaseDamage20Plus,
        reasonCode: PSRTrigger.PhaseDamage20Plus,
      }),
    );
    await battle.restart();
    expect(battle.state.phase).toBe(GamePhase.PhysicalAttack);
    expect(battle.state.units[unitId].pendingPSRs).toHaveLength(1);
    await battle.nextPhase('host');
    expect(rolledIn()).toEqual([GamePhase.PhysicalAttack]);
    await battle.restart();
    await finishRound();
    expect(rolledIn()).toEqual([GamePhase.PhysicalAttack]);
  });

  it('does not roll again what the weapon phase already rolled', async () => {
    battle = await CrewBattle.open(options);
    await battle.untilPhase(GamePhase.WeaponAttack);
    await battle.record((game, sequence) =>
      createDamageAppliedEvent({
        gameId: game.id,
        sequence,
        turn: 1,
        unitId,
        location: 'center_torso',
        damage: 20,
        armorRemaining: 27,
        structureRemaining: 31,
        locationDestroyed: false,
      }),
    );
    await battle.nextPhase('host');
    expect(rolledIn()).toEqual([GamePhase.WeaponAttack]);
    await battle.restart();
    await finishRound();
    expect(rolledIn()).toEqual([GamePhase.WeaponAttack]);
  });
});
