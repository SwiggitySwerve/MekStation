import {
  Facing,
  GameSide,
  physicalPhaseSession,
  withUnitState,
  withPhysicalPositions,
  declarePhysicalAttack,
  type IPhysicalAttackContext,
} from './battlemechPhysicalCombat.behavior.test-helpers';

/** A declared charge with a third Mek, the domino blocker, at (1,1). */
export function declareDominoCharge(context: IPhysicalAttackContext) {
  const positioned = withPhysicalPositions(
    physicalPhaseSession([
      {
        id: 'domino-blocker',
        name: 'Domino Blocker',
        side: GameSide.Opponent,
        unitRef: 'domino-blocker-ref',
        pilotRef: 'domino-blocker-pilot',
        gunnery: 4,
        piloting: 5,
      },
    ]),
    {
      facing: Facing.South,
    },
  );
  let declared = declarePhysicalAttack(
    positioned,
    'attacker',
    'target',
    'charge',
    context,
  );
  declared = withUnitState(declared, 'attacker', {
    position: { q: 0, r: 0 },
    facing: Facing.South,
  });
  declared = withUnitState(declared, 'target', {
    position: { q: 1, r: 0 },
  });
  return withUnitState(declared, 'domino-blocker', {
    position: { q: 1, r: 1 },
  });
}
