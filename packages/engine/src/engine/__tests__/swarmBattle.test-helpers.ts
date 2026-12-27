import type { ISwarmFacts } from '@/utils/gameplay/physicalAttacks/swarmAttack';

import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { type IPhysicalAttackInput } from '@/utils/gameplay/physicalAttacks';

import type { ICatalogBattle } from './catalogBattle';

const facts: ISwarmFacts = {
  activeTroopers: 5,
  magneticClaws: false,
  cannotClimb: false,
  swims: false,
  targetSwarmed: false,
  attachedToTarget: false,
  burdened: false,
  jumpedOnBooster: false,
  swarming: false,
  targetQuirks: [],
};

/** A squad's swarm attack on a 'Mech in its hex, with the given changes. */
export const swarmAttackInput = (
  squad: Partial<ISwarmFacts> = {},
  rest: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput => ({
  attackType: 'swarm',
  attackerTonnage: 5,
  pilotingSkill: 5,
  componentDamage: DEFAULT_COMPONENT_DAMAGE,
  targetUnitType: 'BattleMech',
  targetDistance: 0,
  swarm: { ...facts, ...squad },
  ...rest,
});

/** The attacker swarms the target and the phase resolves. */
export function swarm(battle: ICatalogBattle): ICatalogBattle {
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  // An attack roll of 12; each die is the first of a pair.
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  return battle;
}

/** A swarm that must attach; a vehicle, which acts first, holds its fire. */
export function attach(battle: ICatalogBattle): ICatalogBattle {
  const units = () => battle.session.getSession().currentState.units;
  if (units().target.combatState?.kind === 'vehicle') {
    battle.session.applyVolley('target', []);
  }
  swarm(battle);
  expect(units().target.swarmedByUnitId).toBe('attacker');
  return battle;
}
