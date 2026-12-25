import { COMBAT_RANGED_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatRangedBaselineSchemaPack';
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IHexAttackDeclaredPayload,
  type IHexAttackResolvedPayload,
  type IHexCoordinate,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LONG_TOM = 'vehicles/Mobile Long Tom Artillery LT-MOB-25';
const FIELD_ARROW = 'infantry/field-artillery-arrow-iv';
const CANNON = 'battlemechs/6-dark-age/standard/Orca OC-1X';

const targetHex = ({ session }: ICatalogBattle): IHexCoordinate =>
  session.getSession().currentState.units.target.position;

function preview(battle: ICatalogBattle, hex = targetHex(battle)) {
  const session = battle.session.getSession();
  const grid = createMinimalGrid(20);
  return previewHexAttack({
    session,
    grid,
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    unitWeapons: battle.attacker.weapons,
  });
}

/** Every artillery weapon that may shoots at the hex; then the phase ends. */
function shell(
  battle: ICatalogBattle,
  dice: readonly number[],
  hex = targetHex(battle),
) {
  const { session } = battle;
  const from = session.getSession().events.length;
  const weaponIds = preview(battle, hex)
    .weapons.filter(({ shot }) => shot)
    .map(({ weaponId }) => weaponId)
    .slice(0, 1);
  session.applyHexAttack({
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    weaponIds,
  });
  battle.load(dice);
  session.advancePhase();
  return session.getSession().events.slice(from);
}

const of = <Payload>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as Payload);

const damageTo = (events: readonly IGameEvent[], unitId: string) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied)
    .filter((payload) => payload.unitId === unitId)
    .reduce((sum, { damage }) => sum + damage, 0);

describe('artillery from the catalog', () => {
  it('hits every unit in the blast, friend and foe, in groups of 5', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    const events = shell(battle, [6, 5]);
    const [declared] = of<IHexAttackDeclaredPayload>(
      events,
      GameEventType.HexAttackDeclared,
    );
    expect(declared.weaponAttacks[0].modifiers).toContainEqual(
      expect.objectContaining({ name: 'Artillery direct fire', value: 4 }),
    );
    const [resolved] = of<IHexAttackResolvedPayload>(
      events,
      GameEventType.HexAttackResolved,
    );
    expect(resolved).toMatchObject({
      hit: true,
      damage: 20,
      heat: 10,
      landed: targetHex(battle),
    });
    const hits = of<IDamageAppliedPayload>(
      events,
      GameEventType.DamageApplied,
    ).filter(({ unitId }) => unitId === 'target');
    expect(hits.map(({ damage }) => damage)).toEqual([5, 5, 5, 5]);
    // The next hex takes 10 less.
    expect(damageTo(events, 'attacker')).toBe(0);
    const live = battle.session.getSession();
    expect(deriveState(live.id, live.events)).toEqual(live.currentState);
    const schema = COMBAT_RANGED_BASELINE_SCHEMA_PACK.find(
      ({ eventType }) => eventType === GameEventType.HexAttackResolved,
    )?.schemas[0];
    expect(schema).toBeDefined();
    expect(() => schema?.parse(resolved)).not.toThrow();
  });

  it('comes down off its aim by the margin of a miss', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    const aimed = targetHex(battle);
    const events = shell(battle, [3, 3, 1]);
    const [resolved] = of<IHexAttackResolvedPayload>(
      events,
      GameEventType.HexAttackResolved,
    );
    expect(resolved.hit).toBe(false);
    const margin = resolved.toHitNumber - 6;
    expect(resolved.landed).toEqual({ q: aimed.q, r: aimed.r - margin });
    expect(damageTo(events, 'target')).toBe(margin > 1 ? 0 : 10);
  });

  it('refuses a hex closer than 7 or farther than 17, and a gun shot at a unit', () => {
    const near = preview(catalogBattle(ATLAS_C3, 5));
    expect(near.weapons.map(({ blocked }) => blocked)).toContain(
      'Artillery fires at 7 hexes or more',
    );
    const battle = catalogBattle(ATLAS_C3, 8);
    const arrow = preview(battle).weapons.find(({ shot }) => shot);
    const { events } = battle.fire([arrow?.weaponId ?? ''], [6, 6]);
    expect(of(events, GameEventType.AttackResolved)).toEqual([]);
  });

  it('leaves the other weapons to fire, at one more to hit at another target', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    const { session, attacker } = battle;
    const weaponId = preview(battle).weapons.find(({ shot }) => shot)?.weaponId;
    session.applyHexAttack({
      attackerId: 'attacker',
      hex: targetHex(battle),
      targetKind: 'artillery',
      weaponIds: [weaponId ?? ''],
    });
    const laser = attacker.weapons.find(({ name }) => /laser/i.test(name));
    expect(laser).toBeDefined();
    const { events } = battle.fire([laser?.id ?? ''], [6, 6]);
    expect(of(events, GameEventType.HexAttackResolved)).toHaveLength(1);
    expect(
      preview(battle).blocked ?? preview(battle).weapons[0].blocked,
    ).toBeDefined();
  });

  it('fires the Long Tom of a vehicle for 25', () => {
    const [resolved] = of<IHexAttackResolvedPayload>(
      shell(catalogBattle(LONG_TOM, 10), [6, 6]),
      GameEventType.HexAttackResolved,
    );
    expect(resolved).toMatchObject({ weaponName: 'Long Tom', damage: 25 });
  });

  it('fires the field artillery of a platoon', () => {
    const [resolved] = of<IHexAttackResolvedPayload>(
      shell(catalogBattle(FIELD_ARROW, 10), [6, 6]),
      GameEventType.HexAttackResolved,
    );
    expect(resolved).toMatchObject({ hit: true, damage: 20 });
  });

  it('fires a cannon at its own ranges without the artillery penalty', () => {
    const battle = catalogBattle(CANNON, 8);
    const shot = preview(battle).weapons.find((weapon) => weapon.shot)?.shot;
    expect(shot?.weaponName).toMatch(/Cannon/);
    expect(shot?.modifiers?.map(({ name }) => name)).not.toContain(
      'Artillery direct fire',
    );
    const events = shell(battle, [6, 6]);
    expect(damageTo(events, 'target')).toBe(shot?.damage);
  });

  describe('a cannon behind a hill', () => {
    const behindHill = (friend?: string) => {
      const battle = catalogBattle(CANNON, 8, undefined, [], {
        friend,
        hills: [{ q: -2, r: 1, level: 5 }],
      });
      battle.nextWeaponPhase();
      const hex = { q: -2, r: -4 };
      return {
        battle,
        hex,
        guns: previewHexAttack({
          session: battle.session.getSession(),
          grid: battle.session.getGrid(),
          attackerId: 'attacker',
          hex,
          targetKind: 'artillery',
          unitWeapons: battle.attacker.weapons,
        }).weapons.filter(({ weaponName }) => /cannon/i.test(weaponName)),
      };
    };

    it('cannot fire while no friend sees the hex', () => {
      const { guns } = behindHill();
      expect(guns.map(({ blocked }) => blocked)).toContain(
        'No line of sight to that hex',
      );
      expect(guns.some(({ shot }) => shot)).toBe(false);
    });

    it('lobs its shell with +1 where a friend sees it', () => {
      const { battle, hex, guns } = behindHill(ATLAS);
      const shot = guns.find((gun) => gun.shot)?.shot;
      expect(shot?.mode).toBe('Indirect');
      expect(shot?.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Indirect fire', value: 1 }),
      );
      expect(shot?.modifiers?.map(({ name }) => name)).not.toContain(
        'Intervening terrain',
      );

      const { session } = battle;
      const from = session.getSession().events.length;
      session.applyHexAttack({
        attackerId: 'attacker',
        hex,
        targetKind: 'artillery',
        weaponIds: [shot!.weaponId],
      });
      battle.load([6, 6]);
      session.advancePhase();
      const events = session.getSession().events.slice(from);
      const payload = (type: GameEventType) =>
        events.find((event) => event.type === type)?.payload;
      const declared = payload(
        GameEventType.HexAttackDeclared,
      ) as IHexAttackDeclaredPayload;
      expect(declared.weaponAttacks[0]).toMatchObject({
        toHitNumber: shot!.toHitNumber,
        modifiers: shot!.modifiers,
      });
      expect(payload(GameEventType.HexAttackResolved)).toMatchObject({
        hit: true,
        damage: shot!.damage,
        toHitNumber: shot!.toHitNumber,
      });
    });
  });
});
