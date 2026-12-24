/**
 * Flipping the arms to the rear on catalog units. MegaMek 48fcb2f64:
 * MekWithArms.java:66-85, Mek.java:2664-2665, Entity.java:8123,
 * FiringDisplay.java updateFlipArms/torsoTwist, PunchAttackAction.java:166.
 */
import type { IAttackDeclaredPayload, IGameEvent } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { projectAIUnit } from '@/simulation/ai/AIUnitProjection';
import { giveRunnerGearOrders } from '@/simulation/runner/phases/weaponAttackGear';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { deriveState } from '@/utils/gameplay/gameState';
import { canPunch } from '@/utils/gameplay/physicalAttacks';
import {
  attackerArcContextFromToken,
  attackerArcContextFromUnitState,
  weaponMountCanFireAtHex,
} from '@/utils/gameplay/weaponMountFiringArc';

import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import {
  ATLAS,
  payloads,
  plain,
  reach,
  unit,
} from './catalogQuirks.test-helpers';

/** Neither arm has a lower arm or a hand actuator. */
const RIFLEMAN = 'Rifleman RFL-3N';
/** Lower arm actuators, and the quirk Hyper-Extending Actuators. */
const MARAUDER = 'Marauder MAD-3R';

/** The attacker turned away from a target three hexes off. */
function turnedAway(file: CatalogUnitFile) {
  const battle = catalogBattle(file, 3, ATLAS);
  const { session, attacker } = battle;
  const state = () => session.getSession().currentState.units[attacker.id];
  reach(battle, GamePhase.Movement);
  session.applyMovement(
    attacker.id,
    state().position,
    Facing.South,
    MovementType.Walk,
  );
  reach(battle, GamePhase.WeaponAttack);
  session.passActivation(battle.target.id);
  return { ...battle, state };
}

type Battle = ReturnType<typeof turnedAway>;

const flips = (battle: Battle) =>
  equipmentOrders(battle.session.getSession(), battle.attacker.id).filter(
    (order) => order.weaponId === 'flip_arms',
  );

function flip(battle: Battle): void {
  const [order] = flips(battle);
  expect(order).toBeDefined();
  battle.session.switchEquipment(battle.attacker.id, order.on, order.weaponId);
}

/** The weapons the battle lets the attacker declare against its target. */
function declared(battle: Battle, weaponIds: readonly string[]) {
  battle.session.applyAttack(battle.attacker.id, battle.target.id, [
    ...weaponIds,
  ]);
  return (
    payloads<IAttackDeclaredPayload>(battle, GameEventType.AttackDeclared).at(
      -1,
    )?.weapons ?? []
  );
}

const weaponsAt = (battle: Battle, location: string) =>
  Array.from(
    new Set(
      (battle.state().criticalSlotManifest?.[location] ?? []).flatMap((slot) =>
        slot.componentType === 'weapon' && slot.weaponId ? [slot.weaponId] : [],
      ),
    ),
  );

describe('flipping the arms to the rear', () => {
  it('lets arm weapons, and no torso weapon, fire behind the unit', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    const [gun] = weaponsAt(battle, 'left_arm');
    const [torso] = weaponsAt(battle, 'left_torso');
    expect(flips(battle).map((o) => o.label)).toEqual([
      'Flip Arms to the Rear',
    ]);
    flip(battle);
    expect(battle.state().armsFlipped).toBe(true);
    expect(flips(battle).map((o) => o.label)).toEqual(['Arms Forward']);
    // The map preview's token reads the same arc as the battle's state.
    const id = battle.attacker.id;
    const state = battle.state();
    const at =
      battle.session.getSession().currentState.units[battle.target.id].position;
    const weapon = battle.attacker.weapons.find((w) => w.id === gun)!;
    for (const context of [
      attackerArcContextFromUnitState(id, state),
      attackerArcContextFromToken(
        unitStateToToken(id, state, { name: id, side: state.side }),
      ),
    ]) {
      expect(weaponMountCanFireAtHex(context, weapon, at)).toBe(true);
    }
    expect(declared(battle, [torso])).toEqual([]);
    expect(declared(battle, [gun])).toEqual([gun]);
  });

  it('does not fire behind with the arms forward', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    expect(declared(battle, weaponsAt(battle, 'left_arm'))).toEqual([]);
  });

  it('bars a punch, and ends with the turn', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    flip(battle);
    expect(
      canPunch({
        attackType: 'punch',
        attackerArmsFlipped: battle.state().armsFlipped,
      } as Parameters<typeof canPunch>[0]).reasonCode,
    ).toBe('ArmsFlipped');
    battle.session.passActivation(battle.attacker.id);
    battle.nextWeaponPhase();
    expect(battle.state().armsFlipped).toBeUndefined();
  });

  it('is not offered once the unit has declared fire, or while prone', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    const session = battle.session.getSession();
    const prone = {
      ...session,
      currentState: {
        ...session.currentState,
        units: {
          ...session.currentState.units,
          [battle.attacker.id]: { ...battle.state(), prone: true },
        },
      },
    };
    expect(
      equipmentOrders(prone, battle.attacker.id).filter(
        (o) => o.weaponId === 'flip_arms',
      ),
    ).toEqual([]);
    flip(battle);
    declared(battle, weaponsAt(battle, 'left_arm'));
    expect(flips(battle)).toEqual([]);
  });

  it('goes to a quirk, never to a hand actuator or a four-legged unit', () => {
    expect(flips(turnedAway(unit(MARAUDER)))).toHaveLength(1);
    expect(flips(turnedAway(plain(MARAUDER)))).toEqual([]);
    expect(flips(turnedAway(plain('Atlas AS7-D')))).toEqual([]);
    expect(flips(turnedAway(unit('Barghest BGS-1T')))).toEqual([]);
  });

  it('never goes together with a torso twist', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    const id = battle.attacker.id;
    // South is the front, so one hexside off is a twist.
    battle.session.torsoTwist(id, Facing.Southwest);
    flip(battle);
    expect(battle.state().secondaryFacing).toBe(Facing.South);
    expect(battle.state().torsoTwist).toBeUndefined();
    battle.session.torsoTwist(id, Facing.Southeast);
    expect(battle.state().secondaryFacing).toBe(Facing.Southeast);
    expect(battle.state().armsFlipped).toBeUndefined();
  });

  it('holds the flip once fire is declared', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    flip(battle);
    declared(battle, weaponsAt(battle, 'left_arm'));
    battle.session.torsoTwist(battle.attacker.id, Facing.Southwest);
    expect(battle.state().armsFlipped).toBe(true);
  });

  it('rebuilds from the events, and adds nothing to a battle without it', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    const rebuilt = () => {
      const { id, events } = battle.session.getSession();
      return deriveState(id, JSON.parse(JSON.stringify(events))).units[
        battle.attacker.id
      ];
    };
    expect('armsFlipped' in rebuilt() && rebuilt().armsFlipped).toBeFalsy();
    flip(battle);
    expect(rebuilt().armsFlipped).toBe(true);
  });

  it('is used by the computer for a target behind it', () => {
    const battle = turnedAway(unit(RIFLEMAN));
    battle.session.runAITurn(GameSide.Player, battle.attacker.id);
    expect(battle.state().armsFlipped).toBe(true);
    const [shot] = payloads<IAttackDeclaredPayload>(
      battle,
      GameEventType.AttackDeclared,
    );
    const arms = [
      ...weaponsAt(battle, 'left_arm'),
      ...weaponsAt(battle, 'right_arm'),
    ];
    expect(shot.weapons.length).toBeGreaterThan(0);
    expect(arms).toEqual(expect.arrayContaining([...shot.weapons]));
  });

  it('is ordered in the simulator for shots planned with it', () => {
    const { session, attacker, target } = turnedAway(unit(RIFLEMAN));
    const { currentState } = session.getSession();
    const events: IGameEvent[] = [];
    const after = giveRunnerGearOrders({
      currentState,
      events,
      gameId: 'simulated',
      shooter: projectAIUnit(
        currentState.units[attacker.id]!,
        attacker.weapons,
        4,
        {},
      ),
      enemies: [],
      attack: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: attacker.id,
          targetId: target.id,
          weapons: [],
          flipArms: true,
        },
      },
    });
    expect(after.units[attacker.id]!.armsFlipped).toBe(true);
    expect(events).toHaveLength(1);
  });
});
