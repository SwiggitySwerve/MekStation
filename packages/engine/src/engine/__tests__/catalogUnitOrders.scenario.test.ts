/**
 * Three orders a player gives a unit, MegaMek 48fcb2f64a1b: an ECM suite's mode
 * (Entity.java:14725-14767, ComputeECM.java), shutting down and starting up
 * (MovePathHandler.java:3317-3325, HeatResolver.java:630-671) and Dodge
 * Maneuver (DodgeAction.java, Compute.java:2907-2910).
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { hydrateC3NetworkStateFromGameState } from '@/utils/gameplay/c3Network/stateHydration';
import { stealthArmorHeat } from '@/utils/gameplay/heat';
import { missileShotContext } from '@/utils/gameplay/missileGuidance';
import { mayOrderStealthArmorSwitch } from '@/utils/gameplay/stealthArmorSwitch';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Guardian ECM, Narc and an SRM 6. */
const RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';
/** A Clan ECM suite. */
const CLAN_ECM =
  'battlemechs/3-succession-wars/advanced/Atlas II AS7-D-H (Kerensky)';
/** A C3 slave with a Guardian ECM suite. */
const C3_ECM = 'battlemechs/4-clan-invasion/advanced/Hermes HER-4K';
const C3_MASTER = 'battlemechs/4-clan-invasion/advanced/BattleMaster BLR-CM';
/** Stealth armor and a Guardian ECM suite. */
const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const TANK = 'vehicles/Scorpion Light Tank';

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;
const unitOf = (battle: ICatalogBattle, id: string) =>
  stateOf(battle).units[id];
const orders = (battle: ICatalogBattle, id: string) =>
  availableUnitOrders(battle.session.getSession(), id);

/** Play on to the next time the battle enters `phase`. */
function reach(battle: ICatalogBattle, phase: GamePhase): void {
  for (let steps = 0; steps < 10; steps++) {
    battle.session.advancePhase();
    if (stateOf(battle).phase === phase) return;
  }
  throw new Error(`The battle never reached ${phase}`);
}

/** Pass the units ahead of `id` until it is the one that acts. */
function activate(battle: ICatalogBattle, id: string): void {
  for (let passes = 0; passes < 4; passes++) {
    const active = battle.session.getActiveUnitId();
    if (active === id) return;
    if (!active) break;
    battle.session.passActivation(active);
  }
  throw new Error(`${id} never acts`);
}

function give(
  battle: ICatalogBattle,
  id: string,
  order: Parameters<ICatalogBattle['session']['giveUnitOrder']>[1],
): void {
  activate(battle, id);
  battle.session.giveUnitOrder(id, order);
}

/**
 * SRM 6 damage against a target the Raven marked with a Narc pod the turn
 * before, ordering ECCM that same turn or not. A pod homes for 2 more on the
 * cluster table unless ECM covers its target (MissileWeaponHandler.java:224).
 */
function narcedSalvo(target: string, distance: number, eccm: boolean): number {
  const battle = catalogBattle(RAVEN, distance, target);
  const weapon = (name: RegExp) =>
    battle.attacker.weapons.find((w) => name.test(w.name))!.id;
  if (eccm) give(battle, 'attacker', 'eccm');
  else activate(battle, 'attacker');
  battle.fire([weapon(/narc/i)], [6, 6, 4, 3]);
  battle.nextWeaponPhase();
  const srm = weapon(/SRM 6/);
  const resolved = battle
    .fire([srm], [6, 6, 4, 3, 4, 3, 4, 3])
    .events.find((event) => event.type === GameEventType.AttackResolved)!
    .payload as IAttackResolvedPayload;
  return resolved.damage!;
}

/** Four missiles of a cluster roll of 7, and five of a roll of 9. */
const PLAIN = 8;
const HOMING = 10;

describe('an ECM suite switched to ECCM', () => {
  it('lets Narc guide missiles into ECM from the next turn', () => {
    expect(narcedSalvo(RAVEN, 6, false)).toBe(PLAIN);
    expect(narcedSalvo(RAVEN, 6, true)).toBe(HOMING);

    const battle = catalogBattle(RAVEN, 6, RAVEN);
    give(battle, 'attacker', 'eccm');
    expect(unitOf(battle, 'attacker')).toMatchObject({
      pendingECMMode: 'eccm',
    });
    expect(unitOf(battle, 'attacker').ecmMode).toBeUndefined();
    battle.nextWeaponPhase();
    expect(unitOf(battle, 'attacker').ecmMode).toBe('eccm');
    // Artemis asks about the whole flight path, which ECCM now clears too.
    const shot = missileShotContext(
      stateOf(battle),
      'attacker',
      'target',
      8,
      6,
    );
    expect(shot).toMatchObject({
      targetEcmProtected: false,
      flightPathEcmAffected: false,
    });
  });

  it('counters a Clan suite as it does a Guardian', () => {
    expect(narcedSalvo(CLAN_ECM, 6, false)).toBe(PLAIN);
    expect(narcedSalvo(CLAN_ECM, 6, true)).toBe(HOMING);
  });

  it('does not counter ECM over a target it does not reach', () => {
    expect(narcedSalvo(RAVEN, 9, true)).toBe(PLAIN);
  });

  it('brings a C3 slave back into its network', () => {
    const battle = catalogBattle(C3_ECM, 5, RAVEN, [], { friend: C3_MASTER });
    const cutOff = () =>
      hydrateC3NetworkStateFromGameState(stateOf(battle))
        ?.networks.flatMap((network) => network.members)
        .find((member) => member.entityId === 'attacker')?.ecmDisrupted;
    expect(cutOff()).toBe(true);

    give(battle, 'attacker', 'eccm');
    reach(battle, GamePhase.WeaponAttack);

    expect(cutOff()).toBe(false);
  });

  it('is offered each mode it is not on, and nothing without a suite', () => {
    const battle = catalogBattle(RAVEN, 6, ATLAS);
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker')).toEqual(['eccm', 'ecm-off']);
    give(battle, 'attacker', 'ecm-off');
    expect(orders(battle, 'attacker')).toEqual(['ecm', 'eccm']);
    expect(orders(battle, 'target')).toEqual([]);
  });

  it('keeps stealth armor on but hiding nothing, and is not switched off', () => {
    const battle = catalogBattle(ATLAS, 9, ARCHER);
    activate(battle, 'target');
    expect(orders(battle, 'target')).toEqual(['eccm']);

    give(battle, 'target', 'eccm');
    battle.nextWeaponPhase();
    activate(battle, 'attacker');
    battle.session.applyAttack('attacker', 'target', [
      battle.attacker.weapons[0].id,
    ]);
    const shot = battle.session
      .getSession()
      .events.findLast((e) => e.type === GameEventType.AttackDeclared)!
      .payload as IAttackDeclaredPayload;

    expect(stealthArmorHeat(unitOf(battle, 'target'))).toBe(10);
    expect(shot.modifiers.map(({ name }) => name)).not.toContain(
      'Stealth Armor',
    );
  });

  it('refuses to switch stealth armor on for a suite ordered off', () => {
    const battle = catalogBattle(ATLAS, 9, ARCHER);
    activate(battle, 'target');
    battle.session.switchStealthArmor('target', false);
    battle.nextWeaponPhase();
    give(battle, 'target', 'ecm-off');

    expect(
      mayOrderStealthArmorSwitch(battle.session.getSession(), 'target'),
    ).toBe(false);
  });
});

describe('a unit shut down on purpose', () => {
  const inMovement = (attacker = ATLAS) => {
    const battle = catalogBattle(attacker, 3, ATLAS);
    reach(battle, GamePhase.Movement);
    return battle;
  };

  it('stays down until it is started up in a later movement phase', () => {
    const battle = inMovement();
    give(battle, 'attacker', 'shut-down');
    expect(unitOf(battle, 'attacker')).toMatchObject({
      shutdown: true,
      lockState: LockState.Locked,
    });

    reach(battle, GamePhase.WeaponAttack);
    activate(battle, 'target');
    battle.session.applyAttack('target', 'attacker', [
      battle.target.weapons[0].id,
    ]);
    const shot = battle.session
      .getSession()
      .events.findLast((e) => e.type === GameEventType.AttackDeclared)!
      .payload as IAttackDeclaredPayload;
    expect(shot.modifiers.map(({ name }) => name)).toContain('Target Immobile');
    expect(battle.session.getActiveUnitId()).not.toBe('attacker');

    // Heat 0 restarts a unit shut down by heat, not this one.
    reach(battle, GamePhase.Movement);
    expect(unitOf(battle, 'attacker').shutdown).toBe(true);
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker')).toEqual(['start-up']);
    battle.session.giveUnitOrder('attacker', 'start-up');
    expect(unitOf(battle, 'attacker')).toMatchObject({
      shutdown: false,
      lockState: LockState.Locked,
    });

    reach(battle, GamePhase.WeaponAttack);
    activate(battle, 'attacker');
  });

  it('cannot move or go prone while down', () => {
    const battle = inMovement();
    give(battle, 'attacker', 'shut-down');
    reach(battle, GamePhase.Movement);
    activate(battle, 'attacker');
    const { position, facing } = unitOf(battle, 'attacker');
    battle.session.goProne('attacker');
    battle.session.applyMovement(
      'attacker',
      { q: position.q, r: position.r + 1 },
      facing,
      MovementType.Walk,
    );

    expect(unitOf(battle, 'attacker')).toMatchObject({ position });
    expect(unitOf(battle, 'attacker').prone).toBeFalsy();
  });

  it('is passed by the computer and by hand', () => {
    for (const byComputer of [true, false]) {
      const battle = inMovement();
      give(battle, 'attacker', 'shut-down');
      reach(battle, GamePhase.Movement);
      activate(battle, 'attacker');
      if (byComputer) {
        battle.session.runAITurn(GameSide.Player, 'attacker');
      } else {
        battle.session.passActivation('attacker');
      }

      expect(battle.session.getActiveUnitId()).not.toBe('attacker');
      expect(unitOf(battle, 'attacker').shutdown).toBe(true);
    }
  });

  it('may be a vehicle', () => {
    const battle = inMovement(TANK);
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker')).toEqual(['shut-down']);
  });
});

describe('Dodge Maneuver', () => {
  const DODGER = { abilities: { target: ['dodge_maneuver'] } };
  const inPhysical = (setting = DODGER) => {
    const battle = catalogBattle(ATLAS, 1, ATLAS, [], setting);
    reach(battle, GamePhase.PhysicalAttack);
    return battle;
  };
  /** The attacker's punch as declared after the target had its activation. */
  const punchAfter = (dodge: boolean) => {
    const battle = inPhysical();
    activate(battle, 'target');
    if (dodge) battle.session.giveUnitOrder('target', 'dodge');
    else battle.session.passActivation('target');
    activate(battle, 'attacker');
    battle.session.applyPhysicalAttack(
      'attacker',
      'target',
      'punch',
      'rightArm',
    );
    return battle.session
      .getSession()
      .events.findLast((e) => e.type === GameEventType.PhysicalAttackDeclared)!
      .payload as IPhysicalAttackDeclaredPayload;
  };

  it('adds 2 to physical attacks on the dodger', () => {
    expect(punchAfter(true).toHitNumber).toBe(
      punchAfter(false).toHitNumber + 2,
    );
  });

  it('uses up the dodger’s physical attack and ends with the phase', () => {
    const battle = inPhysical();
    give(battle, 'target', 'dodge');
    expect(unitOf(battle, 'target')).toMatchObject({
      isDodging: true,
      lockState: LockState.Locked,
    });

    reach(battle, GamePhase.Heat);
    expect(unitOf(battle, 'target').isDodging).toBeFalsy();
  });

  it('is offered only to a pilot with the ability, standing', () => {
    const battle = inPhysical();
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker')).toEqual([]);

    const able = inPhysical();
    activate(able, 'target');
    expect(orders(able, 'target')).toEqual(['dodge']);
    const session = able.session.getSession();
    const target = { ...session.currentState.units.target, prone: true };
    const units = { ...session.currentState.units, target };
    expect(
      availableUnitOrders(
        { ...session, currentState: { ...session.currentState, units } },
        'target',
      ),
    ).toEqual([]);
  });
});
