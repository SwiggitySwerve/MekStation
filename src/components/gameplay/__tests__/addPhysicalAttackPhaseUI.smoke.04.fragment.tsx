import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';

import * as H from './addPhysicalAttackPhaseUI.smoke.test-helpers';

const { EMPTY_DAMAGE, GameSide, MovementType } = H;

describe('getEligiblePhysicalAttacks', () => {
  function makeUnit(
    id: string,
    side: import('@/types/gameplay').GameSide,
    q: number,
    r: number,
  ): import('@/types/gameplay').IUnitGameState {
    return {
      id,
      side,
      position: { q, r },
      facing: 0 as unknown as import('@/types/gameplay').Facing,
      heat: 0,
      movementThisTurn:
        'Walk' as unknown as import('@/types/gameplay').MovementType,
      hexesMovedThisTurn: 0,
      armor: {},
      structure: {},
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
      lockState: 'Unlocked' as unknown as import('@/types/gameplay').LockState,
      componentDamage: EMPTY_DAMAGE,
      prone: false,
    };
  }

  const baseContext = {
    attackerTonnage: 65,
    attackerPilotingSkill: 4,
    targetTonnage: 65,
  };

  it('returns an empty list when the target is non-adjacent', () => {
    const attacker = makeUnit('a', GameSide.Player, 0, 0);
    const target = makeUnit('b', GameSide.Opponent, 3, 3);
    const options = getEligiblePhysicalAttacks(attacker, target, baseContext);
    expect(options).toEqual([]);
  });
});
