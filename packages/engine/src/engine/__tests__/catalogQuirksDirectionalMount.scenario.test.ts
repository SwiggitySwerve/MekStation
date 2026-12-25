/**
 * A directional torso mount on a catalog unit: turned by order, against the
 * same unit read without the quirk. MegaMek 48fcb2f64: Mounted.java:1752-1801,
 * TurretFacing.java:76-78, DirectionalTorsoMountRules.java:118-195.
 */
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { projectAIUnit } from '@/simulation/ai/AIUnitProjection';
import { rollMountJam } from '@/simulation/runner/phases/mountJam';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import {
  mountFacingsAfter,
  mountOrders,
} from '@/utils/gameplay/directionalTorsoMounts';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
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

/** A four-legged 'Mech with 360 mounts for both side torsos. */
const BARGHEST = 'Barghest BGS-1T';
/** A two-legged 'Mech with a weapon quirk mount in its center torso. */
const OSIRIS = 'Osiris OSR-3D';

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

const turns = (battle: ReturnType<typeof turnedAway>) =>
  equipmentOrders(battle.session.getSession(), battle.attacker.id).filter(
    (order) => order.label.startsWith('Turn Mount'),
  );

/** The weapons the battle lets the attacker declare against its target. */
function declared(
  battle: ReturnType<typeof turnedAway>,
  weaponIds: readonly string[],
) {
  battle.session.applyAttack(battle.attacker.id, battle.target.id, [
    ...weaponIds,
  ]);
  return (
    payloads<IAttackDeclaredPayload>(battle, GameEventType.AttackDeclared).at(
      -1,
    )?.weapons ?? []
  );
}

const weaponsAt = (battle: ReturnType<typeof turnedAway>, location: string) =>
  (battle.state().criticalSlotManifest?.[location] ?? []).flatMap((slot) =>
    slot.componentType === 'weapon' && slot.weaponId ? [slot.weaponId] : [],
  );

describe('a directional torso mount', () => {
  it('fires behind the unit once the mount is turned', () => {
    const battle = turnedAway(unit(BARGHEST));
    const [gun] = weaponsAt(battle, 'left_torso');
    const order = turns(battle).find(
      (o) => o.label === 'Turn Mount Rear (Left Torso)',
    );
    expect(order).toBeDefined();
    battle.session.switchEquipment(
      battle.attacker.id,
      order!.on,
      order!.weaponId,
    );

    const { target } = battle;
    const at =
      battle.session.getSession().currentState.units[target.id].position;
    const weapon = battle.attacker.weapons.find(({ id }) => id === gun)!;
    const state = battle.state();
    const id = battle.attacker.id;
    // The battle's state and the map preview's token read the same facing.
    for (const context of [
      attackerArcContextFromUnitState(id, state),
      attackerArcContextFromToken(
        unitStateToToken(id, state, { name: id, side: state.side }),
      ),
    ]) {
      expect(weaponMountCanFireAtHex(context, weapon, at)).toBe(true);
    }
    expect(declared(battle, [gun])).toEqual([gun]);
  });

  it('does not fire behind while it faces front', () => {
    const battle = turnedAway(unit(BARGHEST));
    const [gun] = weaponsAt(battle, 'left_torso');
    expect(declared(battle, [gun])).toEqual([]);
  });

  // Only its left torso mount holds weapons.
  it('turns any hexside on a four-legged unit, and is not offered without the quirk', () => {
    expect(turns(turnedAway(unit(BARGHEST)))).toHaveLength(5);
    expect(turns(turnedAway(plain(BARGHEST)))).toEqual([]);
  });

  it('turns straight back to the front beside a weapon that only turns two ways', () => {
    const slot = (slotIndex: number, weaponId: string) => ({
      slotIndex,
      componentType: 'weapon' as const,
      componentName: 'Medium Laser',
      weaponId,
      destroyed: false,
    });
    const quad = {
      isQuad: true,
      criticalSlotManifest: {
        left_torso: [slot(0, 'two-way'), slot(1, 'all-round')],
      },
      weaponQuirks: {
        'two-way': ['direct_torso_mount'],
        'all-round': ['direct_torso_mount_quad'],
      },
    };
    const mountFacings = mountFacingsAfter(quad, 'mount:left_torso:1', true);
    expect(mountFacings).toEqual({ 'all-round': 1 });
    expect(
      mountOrders({ ...quad, mountFacings }, []).map((o) => o.weaponId),
    ).toEqual([0, 2, 3, 4, 5].map((facing) => `mount:left_torso:${facing}`));
  });

  it('turns front or rear only for a weapon quirk on two legs', () => {
    const battle = turnedAway(unit(OSIRIS));
    expect(turns(battle).map((o) => o.label)).toEqual([
      'Turn Mount Rear (Center Torso)',
    ]);
  });

  it('is turned by the computer for a target behind it', () => {
    const battle = turnedAway(unit(BARGHEST));
    const guns = weaponsAt(battle, 'left_torso');
    battle.session.runAITurn(GameSide.Player, battle.attacker.id);
    const facing = battle.state().mountFacings?.[guns[0]!];
    expect([2, 3, 4]).toContain(facing);
    const [shot] = payloads<IAttackDeclaredPayload>(
      battle,
      GameEventType.AttackDeclared,
    );
    expect(guns).toEqual(expect.arrayContaining([...shot!.weapons]));
    expect(shot!.weapons.length).toBeGreaterThan(0);
  });

  it('gives the computer no turn for a jammed mount or without the quirk', () => {
    const battle = turnedAway(unit(BARGHEST));
    const seen = (state: ReturnType<typeof battle.state>) =>
      projectAIUnit(state, battle.attacker.weapons, 4, {}).mountTurns;
    expect(seen(battle.state())).toHaveLength(5);
    expect(
      seen({ ...battle.state(), jammedMounts: ['left_torso'] }),
    ).toBeUndefined();
    expect(seen(turnedAway(plain(BARGHEST)).state())).toBeUndefined();
  });

  it('jams in the simulator as in a battle', () => {
    const battle = turnedAway(unit(BARGHEST));
    const { currentState } = battle.session.getSession();
    const { id } = battle.attacker;
    const hit = { location: 'left_torso', damage: 5 };
    const jammed = rollMountJam(currentState, id, hit, () => 5);
    expect(jammed.jam).toEqual({ mountJamRoll: 10 });
    expect(jammed.state.units[id]!.jammedMounts).toEqual(['left_torso']);
    const held = rollMountJam(currentState, id, hit, () => 4);
    expect(held.state.units[id]!.jammedMounts).toBeUndefined();
  });
});

/** One hit on a Barghest: the location dice, then the dice of the jam check. */
function struck(location: number[], check: number[], file = unit(BARGHEST)) {
  const battle = catalogBattle(ATLAS, 3, file);
  const { session, attacker, target } = battle;
  reach(battle, GamePhase.WeaponAttack);
  const laser = attacker.weapons.find(({ name }) => /medium laser/i.test(name));
  session.applyAttack(attacker.id, target.id, [laser!.id]);
  // To hit, then where; the check takes the first of two dice, twice.
  battle.load([6, 6, ...location, ...check.flatMap((die) => [die, 1])]);
  reach(battle, GamePhase.PhysicalAttack);
  const hit = payloads<IDamageAppliedPayload>(
    battle,
    GameEventType.DamageApplied,
  )[0];
  reach(battle, GamePhase.Movement);
  reach(battle, GamePhase.WeaponAttack);
  const turnable = equipmentOrders(session.getSession(), target.id).some(
    ({ label }) => label.startsWith('Turn Mount'),
  );
  return { hit, turnable };
}

describe('a hit on a directional torso mount', () => {
  // TWDamageManager.java:494-500, DirectionalTorsoMountRules.java:64-107.
  it.each([
    [[5, 4], 9, false],
    [[4, 4], 8, true],
  ])('rolling %j', (check, mountJamRoll, turns) => {
    const { hit, turnable } = struck([4, 4], check);
    expect(hit).toMatchObject({ location: 'left_torso', mountJamRoll });
    expect(turnable).toBe(turns);
  });

  it('rolls nothing where no weapon turns', () => {
    const elsewhere = struck([4, 3], [6, 6]);
    expect(elsewhere.hit.location).toBe('center_torso');
    expect(elsewhere.hit).not.toHaveProperty('mountJamRoll');
    expect(elsewhere.turnable).toBe(true);
    expect(struck([4, 4], [6, 6], plain(BARGHEST)).hit).not.toHaveProperty(
      'mountJamRoll',
    );
  });
});
