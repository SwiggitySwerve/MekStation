/**
 * A quad kicks what is behind it with its rear legs: +1, and every leg must be
 * there with a working hip (KickAttackAction.java:215-228 and :317-322,
 * TWRulesPhysical.java:415-423, TWRulesUnits.java:48, MegaMek 48fcb2f64a1b).
 */
import { Facing, GamePhase, MovementType } from '@/types/gameplay';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';

import { closeQuarters, computerAttacks, playerKick } from './meleeBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 100 ton quad. */
const XANTHOS = 'battlemechs/1-age-of-war/standard/Xanthos XNT-2O';

/** The Xanthos in contact with the Atlas, turned to `facing`. */
function turned(facing: Facing, attackerUnit = XANTHOS) {
  const battle = closeQuarters(attackerUnit, ATLAS);
  const { session } = battle;
  const at = (id: string) => session.getSession().currentState.units[id];
  const until = (phase: GamePhase) => {
    do session.advancePhase();
    while (session.getSession().currentState.phase !== phase);
  };
  until(GamePhase.Movement);
  for (const id of ['attacker', 'target']) {
    const unit = at(id);
    const heading = id === 'attacker' ? facing : unit.facing;
    session.applyMovement(
      id,
      unit.position,
      heading,
      heading === unit.facing ? MovementType.Stationary : MovementType.Walk,
    );
  }
  until(GamePhase.PhysicalAttack);
  return battle;
}

/** The preview's right-leg kick. */
function kick(battle: ReturnType<typeof turned>, unit = {}) {
  const { units } = battle.session.getSession().currentState;
  return getEligiblePhysicalAttacks(
    { ...units.attacker, ...unit },
    units.target,
    {
      attackerTonnage: battle.attacker.tonnage ?? 0,
      attackerPilotingSkill: 5,
    },
  ).find((row) => row.attackType === 'kick' && row.limb === 'rightLeg');
}

const mule = { name: 'Mule kick', value: 1 };

describe('a quad’s mule kick', () => {
  // The same turn of the legs puts the Atlas behind or keeps it ahead.
  it('adds 1 when the target is behind, in preview and declaration', () => {
    const behind = turned(Facing.South);
    const row = kick(behind);
    expect(row?.toHit.allowed).toBe(true);
    expect(row?.toHit.modifiers).toEqual(
      expect.arrayContaining([expect.objectContaining(mule)]),
    );
    const [declaration] = playerKick(behind);
    expect(declaration.toHitNumber).toBe(row?.toHit.finalToHit);
  });

  it('adds nothing to a kick ahead, or to a biped', () => {
    for (const battle of [turned(Facing.North), turned(Facing.South, ATLAS)]) {
      expect(kick(battle)?.toHit.modifiers).not.toEqual(
        expect.arrayContaining([expect.objectContaining(mule)]),
      );
    }
  });

  it('needs the front legs too', () => {
    const behind = turned(Facing.South);
    expect(
      kick(behind, { destroyedLocations: ['left_arm'] })?.toHit,
    ).toMatchObject({ allowed: false });
  });

  it('is what the computer player does, in a battle and the simulator', () => {
    const behind = turned(Facing.South);
    const row = kick(behind);
    expect(row?.toHit.modifiers).toEqual(
      expect.arrayContaining([expect.objectContaining(mule)]),
    );
    const { choice, simulated } = computerAttacks(behind);
    expect(choice).toMatchObject({ attackType: 'kick' });
    expect(simulated).toMatchObject([
      { attackType: 'kick', toHitNumber: row?.toHit.finalToHit },
    ]);
  });
});
