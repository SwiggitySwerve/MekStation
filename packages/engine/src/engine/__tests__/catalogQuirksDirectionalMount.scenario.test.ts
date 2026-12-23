/**
 * A directional torso mount on a catalog unit: turned by order, against the
 * same unit read without the quirk. MegaMek 48fcb2f64: Mounted.java:1752-1801,
 * TurretFacing.java:76-78, DirectionalTorsoMountRules.java:118-195.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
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

  it('turns front or rear only for a weapon quirk on two legs', () => {
    const battle = turnedAway(unit(OSIRIS));
    expect(turns(battle).map((o) => o.label)).toEqual([
      'Turn Mount Rear (Center Torso)',
    ]);
  });
});
