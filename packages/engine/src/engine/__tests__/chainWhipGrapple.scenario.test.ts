/**
 * A chain whip that hits an arm grapples (TWGameManager.java:14663-14723,
 * MegaMek 48fcb2f64a1b): the holder and the held 'Mech stay a hex apart, and
 * the grip ends when the holder moves or fails its roll at the end of a
 * physical attack phase.
 */
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';

import { COMBAT_PHYSICAL_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatPhysicalBaselineSchemaPack';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameState,
  FiringArc,
  type IPhysicalAttackResolvedPayload,
  RangeBracket,
  TokenUnitType,
} from '@/types/gameplay';
import {
  evaluateAttackDeclaration,
  getLiveWeaponLegality,
} from '@/utils/gameplay/attackLegality';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';
import { applyEvent } from '@/utils/gameplay/gameState';
import { applyMovementDeclared } from '@/utils/gameplay/gameState/actionLocking';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  calculateToHit,
} from '@/utils/gameplay/toHit';
import { representedUnitMoveRefusal } from '@/utils/gameplay/unitImmobility';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';
import {
  attackerArcContextFromToken,
  attackerArcContextFromUnitState,
  evaluateWeaponMountArc,
} from '@/utils/gameplay/weaponMountFiringArc';

import { closeQuarters, type MeleeBattle } from './meleeBattle';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 40 tons, lance left, chain whip right, Triple Strength Myomer. */
const NIGHT_STALKER = 'battlemechs/6-dark-age/standard/Night Stalker NSR-K7';

const PROTO = 'protomechs/Gorgon';

/** Attack 6 + 6, location 5 + 5 = 10 (the left arm), grapple roll 6 + 6. */
const ARM_HIT_AND_GRAPPLE = [6, 6, 5, 5, 6, 6];

function duel(): MeleeBattle {
  const battle = closeQuarters(NIGHT_STALKER, ATLAS);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  return battle;
}

function whip({ session, load }: MeleeBattle, dice: readonly number[]) {
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', 'chain-whip', 'rightArm');
  // The battle takes the first face of each pair of dice.
  load(dice.flatMap((die) => [die, 3]));
  session.advancePhase();
  return session.getSession().events.slice(from);
}

const strikes = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.PhysicalAttackResolved)
    .map(({ payload }) => payload as IPhysicalAttackResolvedPayload);

const stateOf = ({ session }: MeleeBattle): IGameState =>
  session.getSession().currentState;

/** The events again, on the state they were recorded on. */
const inPhase = (state: IGameState, phase: GamePhase): IGameState => ({
  ...state,
  phase,
});

describe('a chain whip that hits an arm', () => {
  it('grapples the target, a hex away, and the record accepts it', () => {
    const battle = duel();
    const before = stateOf(battle).units;
    const events = whip(battle, ARM_HIT_AND_GRAPPLE);
    const [strike, grapple] = strikes(events);
    expect(strike).toMatchObject({ hit: true, location: 'left_arm' });
    expect(grapple).toMatchObject({
      attackType: 'grapple',
      hit: true,
      roll: 12,
      chainWhipGrapple: { attackerArm: 'right', targetArm: 'left' },
    });
    const registration = COMBAT_PHYSICAL_BASELINE_SCHEMA_PACK.find(
      ({ eventType }) => eventType === GameEventType.PhysicalAttackResolved,
    )!;
    expect(() => registration.schemas[0]!.parse(grapple)).not.toThrow();

    const { attacker, target } = stateOf(battle).units;
    expect(attacker).toMatchObject({
      grappledUnitId: 'target',
      isGrappleAttacker: true,
      grappleSide: 'right',
      isChainWhipGrappled: true,
      position: before.attacker.position,
    });
    expect(target).toMatchObject({
      grappledUnitId: 'attacker',
      isGrappleAttacker: false,
      grappleSide: 'left',
      isChainWhipGrappled: true,
      position: before.target.position,
      facing: before.target.facing,
    });
    // The grip's roll is no second blow.
    const report = derivePostBattleReport(battle.session.getSession());
    expect(
      report.units.find(({ unitId }) => unitId === 'attacker'),
    ).toMatchObject({ physicalAttacks: 1 });
  });

  it('grapples nothing on a failed roll', () => {
    const battle = duel();
    const events = whip(battle, [6, 6, 5, 5, 1, 1]);
    expect(strikes(events)[1]).toMatchObject({ hit: false, roll: 2 });
    expect(stateOf(battle).units.target.grappledUnitId).toBeUndefined();
  });

  it('holds the target still and leaves the holder free to move', () => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const { attacker, target } = stateOf(battle).units;
    expect(isPhaseActivationEligible(target, GamePhase.Movement)).toBe(false);
    expect(isPhaseActivationEligible(target, GamePhase.WeaponAttack)).toBe(
      true,
    );
    expect(representedUnitMoveRefusal(target)).toBe('Held by a chain whip');
    expect(isPhaseActivationEligible(attacker, GamePhase.Movement)).toBe(true);
    expect(representedUnitMoveRefusal(attacker)).toBeNull();
    // Both units' details name the other end of the whip.
    const roster = [
      { id: 'attacker', name: 'Night Stalker' },
      { id: 'target', name: 'Atlas' },
    ];
    expect(holdStatusLines(attacker, roster)).toEqual([
      'Chain whip holds Atlas',
    ]);
    expect(holdStatusLines(target, roster)).toEqual([
      'Held by the chain whip of Night Stalker',
    ]);
    // A viewer who may not be told of a unit reads nothing.
    expect(holdStatusLines(target, [])).toEqual([]);
  });

  it('lets go when the holder spends movement points, and only then', () => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const state = inPhase(stateOf(battle), GamePhase.Movement);
    const order = (mpUsed: number) =>
      applyMovementDeclared(state, {
        unitId: 'attacker',
        from: state.units.attacker.position,
        to: state.units.attacker.position,
        facing: state.units.attacker.facing,
        movementType: mpUsed ? MovementType.Walk : MovementType.Stationary,
        mpUsed,
        heatGenerated: 0,
      } as never).units;
    expect(order(0).target.grappledUnitId).toBe('attacker');
    expect(order(1).target.grappledUnitId).toBeUndefined();
    expect(order(1).attacker.grappledUnitId).toBeUndefined();
  });

  it('takes the two arms in the grip away, and push and trip', () => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const { units } = stateOf(battle);
    const offered = (attacker: 'attacker' | 'target', other: string) =>
      Object.fromEntries(
        getEligiblePhysicalAttacks(units[attacker]!, units[other]!, {
          attackerTonnage: 40,
          attackerPilotingSkill: 5,
          targetTonnage: 100,
          tacOpsGrapplingEnabled: true,
        }).map((option) => [
          `${option.attackType}:${option.limb ?? ''}`,
          option.restrictionsFailed,
        ]),
      );
    const holder = offered('attacker', 'target');
    expect(holder['chain-whip:rightArm']).toEqual(['ChainWhipGrappled']);
    expect(holder['lance:leftArm']).not.toContain('ChainWhipGrappled');
    expect(holder['punch:rightArm']).toContain('ChainWhipGrappled');
    expect(holder['push:']).toContain('ChainWhipGrappled');
    expect(holder['grapple:']).toContain('ChainWhipGrappled');
    const held = offered('target', 'attacker');
    expect(held['punch:leftArm']).toContain('ChainWhipGrappled');
    expect(held['punch:rightArm']).toEqual([]);
    expect(held['break-grapple:']).toContain('ChainWhipGrappled');
  });

  it('lets each shoot only the other, not with the arm in the grip', () => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const { units } = stateOf(battle);
    const declare = (targetId: string) =>
      evaluateAttackDeclaration({
        session: {
          events: [],
          currentState: stateOf(battle),
        },
        attackerId: 'target',
        targetId,
        weaponIds: ['gun'],
        attackerUnit: units.target,
        targetUnit: { ...units.attacker, id: targetId },
      });
    expect(declare('attacker')).toBeUndefined();
    expect(declare('bystander')?.details).toContain('chain whip');

    const gun = (location: string) =>
      getLiveWeaponLegality({ id: 'gun', location }, units.target);
    expect(gun('left_arm')).toMatchObject({ cause: 'chain_whip_grapple' });
    expect(gun('right_arm')).toEqual({ legal: true });
    expect(
      getLiveWeaponLegality(
        { id: 'gun', location: 'right_arm' },
        units.attacker,
      ),
    ).toMatchObject({ cause: 'chain_whip_grapple' });
  });

  it('puts the partner in every arc, for the battle and the map', () => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const { attacker, target } = stateOf(battle).units;
    const arm = {
      id: 'gun',
      location: 'right_arm',
      mountingArc: FiringArc.Front,
    };
    const reaches = (context: ReturnType<typeof attackerArcContextFromToken>) =>
      evaluateWeaponMountArc(context, arm, attacker.position).inArc;
    const facing = (side: number, unit: typeof target) =>
      attackerArcContextFromUnitState('target', {
        ...unit,
        facing: side as typeof unit.facing,
        secondaryFacing: undefined,
      });
    // A facing from which the arm cannot reach the holder's hex.
    const loose = { ...target, grappledUnitId: undefined };
    const away = [0, 1, 2, 3, 4, 5].find(
      (side) => !reaches(facing(side, loose)),
    )!;
    expect(away).toBeDefined();
    expect(reaches(facing(away, target))).toBe(true);
    const token = {
      unitId: 'target',
      position: target.position,
      facing: away,
      unitType: TokenUnitType.Mech,
      chainWhipGripped: true,
    } as Parameters<typeof attackerArcContextFromToken>[0];
    expect(reaches(attackerArcContextFromToken(token))).toBe(true);
  });

  it('is -2 to shoot for its partner and +1 for anyone else', () => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const { units } = stateOf(battle);
    const grip = (shooter: typeof units.attacker) =>
      calculateToHit({
        attacker: buildWeaponAttackAttackerToHitState(shooter, 4),
        target: buildWeaponAttackTargetToHitState(units.target, false),
        rangeBracket: RangeBracket.Short,
        range: 1,
      }).modifiers.filter(({ name }) => name.startsWith('Chain Whip'));
    expect(grip(units.attacker)).toMatchObject([{ value: -2 }]);
    expect(
      grip({ ...units.attacker, id: 'other', grappledUnitId: undefined }),
    ).toMatchObject([{ value: 1 }]);
  });

  it.each([
    ['holds on a made roll', 6, 'attacker'],
    ['is lost on a failed roll', 1, undefined],
  ])('%s at the end of a later physical phase', (_name, die, holder) => {
    const battle = duel();
    whip(battle, ARM_HIT_AND_GRAPPLE);
    const { session, load } = battle;
    const from = session.getSession().events.length;
    load(Array.from({ length: 200 }, () => die));
    do session.advancePhase();
    while (stateOf(battle).phase !== GamePhase.PhysicalAttack);
    // Entering the new phase keeps the grip; leaving it rolls for it.
    expect(stateOf(battle).units.target.grappledUnitId).toBe('attacker');
    session.advancePhase();
    const checks = strikes(session.getSession().events.slice(from));
    expect(checks).toMatchObject([
      {
        attackType: 'grapple',
        hit: die === 6,
        chainWhipGrapple: { check: 'hold' },
      },
    ]);
    expect(stateOf(battle).units.target.grappledUnitId).toBe(holder);
  });

  // TWGameManager.java:14663-14680: a ProtoMech by either arm or its legs.
  it('grapples a ProtoMech by the limb it hits', () => {
    const lash = (location: readonly [number, number]) => {
      const battle = closeQuarters(NIGHT_STALKER, PROTO);
      for (const id of ['target', 'attacker'])
        hasMoved(battle.session, id, MovementType.Stationary, 0);
      battle.session.completePhysicalAttack('target');
      const events = whip(battle, [6, 6, ...location, 6, 6]);
      const struck = events.find(
        ({ type, payload }) =>
          type === GameEventType.DamageApplied &&
          (payload as IDamageAppliedPayload).unitId === 'target',
      )?.payload as IDamageAppliedPayload | undefined;
      return { battle, limb: struck?.location, grip: strikes(events)[1] };
    };
    const arm = lash([2, 2]);
    expect([arm.limb, arm.grip?.chainWhipGrapple?.targetArm]).toEqual([
      'Right Arm',
      'right',
    ]);
    const { target } = stateOf(arm.battle).units;
    expect(target.grappledUnitId).toBe('attacker');
    expect(representedUnitMoveRefusal(target)).toBe('Held by a chain whip');
    const legs = lash([4, 5]);
    expect(legs.limb).toBe('Legs');
    expect(legs.grip).toMatchObject({ hit: true });
    expect(legs.grip?.chainWhipGrapple).not.toHaveProperty('targetArm');
    expect(stateOf(legs.battle).units.target.grappledUnitId).toBe('attacker');
    const torso = lash([3, 4]);
    expect(torso.limb).toBe('Torso');
    expect(torso.grip).toBeUndefined();
  });

  it('grapples in the simulator as it does in a battle', () => {
    const battle = duel();
    const live = battle.session.getSession();
    const dice = [...ARM_HIT_AND_GRAPPLE];
    const events: IGameEvent[] = [];
    const { state } = runPhysicalAttackForUnit({
      currentState: live.currentState,
      unitId: 'attacker',
      botPlayer: {
        playPhysicalAttackPhase: () => ({
          type: GameEventType.PhysicalAttackDeclared,
          payload: {
            attackerId: 'attacker',
            targetId: 'target',
            attackType: 'chain-whip',
            limb: 'rightArm',
          },
        }),
      } as unknown as IAIPlayer,
      events,
      gameId: live.id,
      random: new SeededRandom(1),
      d6Roller: () => dice.shift() ?? 3,
    });
    expect(strikes(events)).toMatchObject([
      { attackType: 'chain-whip', location: 'left_arm' },
      { attackType: 'grapple', hit: true, roll: 12 },
    ]);
    expect(state.units.target).toMatchObject({
      grappledUnitId: 'attacker',
      grappleSide: 'left',
    });
    // The recorded events rebuild the same pair.
    const rebuilt = events.reduce(applyEvent, live.currentState);
    expect(rebuilt.units.attacker.grappledUnitId).toBe('target');
  });
});
