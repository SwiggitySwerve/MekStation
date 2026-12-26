import {
  applyDamageResultToState,
  buildDamageState,
} from '@/simulation/runner/SimulationRunnerState';
/**
 * Shields: what one does without any order, and the order to raise it or hold
 * it at the side (BipedMek.java:154-161,
 * Mek.java:1839-1865, TWRulesPhysical.java:76-83, MegaMek 48fcb2f64a1b).
 */
import {
  GameEventType,
  MovementType,
  type CombatLocation,
  type IAttackDeclaredPayload,
  GamePhase,
} from '@/types/gameplay';
import { shieldOrderId } from '@/types/gameplay/GameSessionStatusEvents';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { resolveDamage } from '@/utils/gameplay/damage';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { buildDamageStateFromUnit } from '@/utils/gameplay/gameSessionAttackResolutionHelpers';
import {
  shieldCapacity,
  armShields,
  shieldToHitByWeapon,
} from '@/utils/gameplay/shields';
import { unitSystemStatus } from '@/utils/gameplay/unitOrders';

import { catalogBattle } from './catalogBattle';
import { closeQuarters, declared } from './meleeBattle';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const EXPERIMENTAL = 'battlemechs/6-dark-age/experimental';
/** 75 tons, walk 4, medium shield in the right arm. */
const BLACK_KNIGHT = `${EXPERIMENTAL}/Black Knight BLK-NT-2Y`;
/** 85 tons, walk 5, large shield in the left arm. */
const SASQUATCH = 'battlemechs/4-clan-invasion/standard/Sasquatch SQS-TH-002';
/** 50 tons, walk 5, jump 4, medium shield in the left arm. */
const CENTURION = `${EXPERIMENTAL}/Centurion CN11-OD`;
/** 50 tons, walk 5, jump 5, small shield in the left arm. */
const TREBUCHET = 'battlemechs/6-dark-age/standard/Trebuchet TBT-XK7';

const movement = (file: string) => {
  const capability = catalogBattle(file, 1).session.getMovementCapability(
    'attacker',
  );
  return [capability?.walkMP, capability?.runMP, capability?.jumpMP];
};

describe('a shield, with no order given', () => {
  it.each([
    ['a medium shield takes 1 walking MP', BLACK_KNIGHT, [3, 5, 0]],
    ['a large shield takes 1 walking MP', SASQUATCH, [4, 6, 0]],
    ['a medium shield takes 1 jumping MP', CENTURION, [4, 6, 3]],
    ['a small shield costs nothing', TREBUCHET, [5, 8, 5]],
  ])('%s', (_case, file, expected) => {
    expect(movement(file)).toEqual(expected);
  });

  it('adds 1 to hit for a weapon in its arm only', () => {
    const battle = catalogBattle(TREBUCHET, 3);
    const weapon = (location: string) => {
      const found = battle.attacker.weapons.find(
        (candidate) => candidate.location === location,
      );
      if (!found) throw new Error(`No weapon in ${location}`);
      return found.id;
    };
    const shieldArm = weapon('LEFT_ARM');
    const elsewhere = battle.attacker.weapons.find(
      ({ location }) => location !== 'LEFT_ARM',
    );
    if (!elsewhere) throw new Error('No other weapon');
    const { events } = battle.fire([shieldArm, elsewhere.id], []);
    const declaration = events.find(
      ({ type }) => type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload;
    const shield = (id: string) =>
      declaration.weaponAttacks
        ?.find(({ weaponId }) => weaponId === id)
        ?.modifiers?.find(({ name }) => name === 'Shield');
    expect(shield(shieldArm)).toMatchObject({ value: 1 });
    expect(shield(elsewhere.id)).toBeUndefined();
  });
});

/** A Black Knight ordered to hold its right arm shield in `mode`. */
function holding(mode: 'none' | 'active' | 'passive', distance = 3) {
  const battle = catalogBattle(BLACK_KNIGHT, distance);
  const { session, attacker } = battle;
  const order = shieldOrderId('right_arm', mode);
  session.applyVolley('target', []);
  if (mode !== 'none') session.switchEquipment('attacker', true, order);
  const state = () => session.getSession().currentState.units.attacker;
  const legal = (location: string) => {
    const weapon = attacker.weapons.find(
      (candidate) => candidate.location === location,
    );
    if (!weapon) throw new Error(`No weapon in ${location}`);
    return getLiveWeaponLegality(weapon, state()).legal;
  };
  return { ...battle, state, legal };
}

describe('the shield order', () => {
  it('offers the two other ways to hold a shield', () => {
    const offered = (mode: 'none' | 'active' | 'passive') =>
      equipmentOrders(holding(mode).session.getSession(), 'attacker')
        .filter(({ weaponId }) => weaponId?.startsWith('shield:'))
        .map(({ label }) => label);
    expect(offered('none')).toEqual([
      'Raise Shield (Right Arm)',
      'Hold Shield at Side (Right Arm)',
    ]);
    expect(offered('active')).toEqual([
      'Lower Shield (Right Arm)',
      'Hold Shield at Side (Right Arm)',
    ]);
  });

  it('stops weapons on the side of a raised shield, in the arm and torso', () => {
    const { legal } = holding('active');
    expect([legal('RIGHT_ARM'), legal('LEFT_ARM')]).toEqual([false, true]);
  });

  it('leaves weapons free with the shield out of the way or at the side', () => {
    expect(holding('none').legal('RIGHT_ARM')).toBe(true);
    expect(holding('passive').legal('RIGHT_ARM')).toBe(true);
  });

  it('adds 2 to hit from the arm that holds it at its side', () => {
    const { attacker, fire } = holding('passive');
    const weapon = attacker.weapons.find(
      ({ location }) => location === 'RIGHT_ARM',
    );
    if (!weapon) throw new Error('No weapon in the right arm');
    const { events } = fire([weapon.id], []);
    const declaration = events.find(
      ({ type }) => type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload;
    expect(
      declaration.weaponAttacks?.[0].modifiers?.find(
        ({ name }) => name === 'Shield',
      ),
    ).toMatchObject({ value: 2 });
  });

  it('adds nothing to a rear weapon of the side torso', () => {
    const { session } = catalogBattle(CENTURION, 3);
    session.applyVolley('target', []);
    session.switchEquipment(
      'attacker',
      true,
      shieldOrderId('left_arm', 'passive'),
    );
    const unit = session.getSession().currentState.units.attacker;
    const rear = 'centurion-cn11-od-er-small-laser-1';
    expect(shieldToHitByWeapon(unit)?.[rear]).toBeUndefined();
  });

  it('allows no punch with a raised shield', () => {
    const punch = (shield: boolean) => {
      const battle = closeQuarters(BLACK_KNIGHT, ATLAS);
      const { session } = battle;
      for (const id of ['target', 'attacker']) {
        hasMoved(session, id, MovementType.Stationary, 0);
      }
      session.completePhysicalAttack('target');
      if (shield)
        session.switchEquipment(
          'attacker',
          true,
          shieldOrderId('right_arm', 'active'),
        );
      const from = session.getSession().events.length;
      session.applyPhysicalAttack('attacker', 'target', 'punch', 'rightArm');
      return declared(session.getSession().events.slice(from)).length;
    };
    expect([punch(false), punch(true)]).toEqual([1, 0]);
  });
});

/** A hit on the Black Knight, its right arm shield held in `mode`. */
function struck(
  mode: 'none' | 'active' | 'passive',
  location: CombatLocation,
  damage = 10,
) {
  const unit = holding(mode).state();
  const { result } = resolveDamage(
    buildDamageStateFromUnit(unit, GamePhase.WeaponAttack),
    location,
    damage,
    () => 1,
    { shields: true },
  );
  return result;
}

describe('damage against a medium shield', () => {
  it.each<['none' | 'active' | 'passive', CombatLocation, number]>([
    ['none', 'right_arm', 5],
    ['none', 'right_torso', 10],
    ['passive', 'right_arm', 5],
    ['passive', 'right_torso', 5],
    ['passive', 'right_torso_rear', 10],
    ['passive', 'center_torso', 10],
    ['active', 'right_torso', 5],
    ['active', 'right_leg', 5],
    ['active', 'center_torso', 5],
    ['active', 'right_torso_rear', 5],
    ['active', 'center_torso_rear', 10],
    ['active', 'left_torso', 10],
  ])('held %s, takes 5 of a hit on the %s: %i left', (mode, location, left) => {
    const [first] = struck(mode, location).locationDamages;
    expect(first.damage).toBe(left);
    // What the shield stopped still counts toward the phase's damage.
    expect(first.phaseDamage ?? first.damage).toBe(10);
  });

  it('stops a small head hit, and the pilot is unhurt', () => {
    const result = struck('active', 'head', 4);
    expect(result.locationDamages).toMatchObject([
      { damage: 0, shieldAbsorbed: [{ arm: 'right_arm', absorbed: 4 }] },
    ]);
    expect(result.pilotDamage).toBeUndefined();
  });

  it('takes nothing off a hit that names no blow or shot', () => {
    const unit = holding('active').state();
    const { result } = resolveDamage(
      buildDamageStateFromUnit(unit, GamePhase.WeaponAttack),
      'right_torso',
      10,
    );
    expect(result.locationDamages[0].damage).toBe(10);
  });

  it('loses 1 capacity for each hit of a volley, in battle and simulator', () => {
    const battle = catalogBattle(ATLAS, 3, BLACK_KNIGHT);
    const { session } = battle;
    session.switchEquipment(
      'target',
      true,
      shieldOrderId('right_arm', 'active'),
    );
    session.applyVolley('target', []);
    const weapon = battle.attacker.weapons.find(({ name }) => name === 'AC/20');
    if (!weapon) throw new Error('No AC/20');
    const { events } = battle.fire([weapon.id], [6, 6]);
    expect(
      events.find(({ type }) => type === GameEventType.DamageApplied)?.payload,
    ).toMatchObject({
      location: 'right_torso',
      damage: 15,
      phaseDamage: 20,
      shieldAbsorbed: [{ arm: 'right_arm', absorbed: 5 }],
    });
    const state = session.getSession().currentState;
    const unit = state.units.target;
    expect(unit.shieldDamage).toEqual({ right_arm: 1 });
    expect(shieldCapacity(unit, armShields(unit)[0])).toBe(17);

    const damage = buildDamageState(unit, GamePhase.WeaponAttack);
    const { result, state: after } = resolveDamage(
      damage,
      'right_torso',
      10,
      () => 1,
      { shields: true },
    );
    const simulated = applyDamageResultToState(state, 'target', after, result);
    expect(simulated.units.target.shieldDamage).toEqual({ right_arm: 2 });
  });
});

describe("a shield in a unit's details", () => {
  const lines = (battle: ReturnType<typeof catalogBattle>) =>
    unitSystemStatus(
      battle.session.getSession().currentState.units.attacker,
    ).filter((line) => line.includes('Shield'));

  it('reads how it is held and what it can still take', () => {
    const battle = catalogBattle(BLACK_KNIGHT, 3);
    expect(lines(battle)).toEqual([
      'Medium Shield (Right Arm): Out of the Way, Capacity 18 of 18',
    ]);
    battle.session.applyVolley('target', []);
    battle.session.switchEquipment(
      'attacker',
      true,
      shieldOrderId('right_arm', 'active'),
    );
    expect(lines(battle)).toEqual([
      'Medium Shield (Right Arm): Raised, Capacity 18 of 18',
    ]);
  });

  it('counts the hits it has taken off', () => {
    const unit = catalogBattle(BLACK_KNIGHT, 3).session.getSession()
      .currentState.units.attacker;
    expect(
      unitSystemStatus({ ...unit, shieldDamage: { right_arm: 4 } }),
    ).toContain('Medium Shield (Right Arm): Out of the Way, Capacity 14 of 18');
  });
});
